#!/usr/bin/env python3
"""Check the Kubernetes, local gateway and static service routing contract."""
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

from render import APP, BACKEND

HERE = Path(__file__).resolve().parent
IMAGE = "registry.example/team/kubuddy-frontend@sha256:" + "c" * 64


def run(*args, image=IMAGE):
    return subprocess.run(
        [sys.executable, str(HERE / "render.py"), "--image", image, *args],
        capture_output=True, text=True, check=False,
    )


class DeploymentTest(unittest.TestCase):
    def test_independent(self):
        deployment, service = json.loads(run("--namespace", "buddy", "--replicas", "3",
                                             "--pull-secret", "pull").stdout)["items"]
        self.assertEqual(deployment["metadata"]["namespace"], "buddy")
        self.assertEqual(deployment["spec"]["replicas"], 3)
        self.assertEqual(service["metadata"]["name"], APP)
        template = deployment["spec"]["template"]
        self.assertEqual(template["metadata"]["labels"], service["spec"]["selector"])
        pod = template["spec"]
        self.assertFalse(pod["automountServiceAccountToken"])
        self.assertTrue(pod["securityContext"]["runAsNonRoot"])
        self.assertEqual(pod["imagePullSecrets"], [{"name": "pull"}])
        container, = pod["containers"]
        self.assertTrue(container["securityContext"]["readOnlyRootFilesystem"])
        self.assertEqual(container["image"], IMAGE)
        self.assertNotIn("env", container)
        port, = service["spec"]["ports"]
        self.assertEqual(port["targetPort"], container["ports"][0]["name"])
        self.assertEqual(port["port"], 8080)

    def test_origin(self):
        args = ["--host", "ku.example", "--ingress-class", "nginx",
                "--tls-secret", "cert", "--api-service", "backend"]
        ingress = json.loads(run(*args).stdout)["items"][2]["spec"]
        self.assertEqual(ingress["tls"], [{"hosts": ["ku.example"], "secretName": "cert"}])
        rule, = ingress["rules"]
        self.assertEqual(rule["host"], "ku.example")
        paths = rule["http"]["paths"]
        self.assertEqual([p["path"] for p in paths], [*BACKEND, "/"])
        for p in paths:
            self.assertEqual(p["pathType"], "Prefix")
            self.assertEqual(p["backend"]["service"], {
                "name": APP if p["path"] == "/" else "backend", "port": {"number": 8080}
            })
        expected = {"/api", "/k8s-api", "/k8s-proxy", "/k8s-ws", "/k8s-upload",
                    "/k8s-download", "/mcp", "/mcp-subscriptions", "/v3/api-docs",
                    "/healthz", "/readyz", "/version", "/status", "/metrics"}
        self.assertCountEqual(BACKEND, expected)
        for file in ("nginx.conf", "local-gateway.conf"):
            config = (HERE / file).read_text()
            match = re.search(r"location ~ \^/\((api\|[^)]+)\)\(/\|\$\)", config)
            self.assertIsNotNone(match, file)
            self.assertCountEqual(["/" + p for p in match[1].split("|")], BACKEND)

    def test_reject_unsafe_arguments(self):
        for args in [["--replicas", "0"], ["--host", "ku.example"], ["--tls-secret", "cert"],
                     ["--api-service", APP], ["--ingress-class", "nginx"]]:
            self.assertEqual(run(*args).returncode, 2)
        self.assertEqual(run(image="ku/frontend:latest").returncode, 2)


if __name__ == "__main__":
    unittest.main()
