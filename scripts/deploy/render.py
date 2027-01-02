#!/usr/bin/env python3
"""Render the console Deployment and Service, plus an optional same-origin Ingress."""
import argparse
import json
import re

APP = "kubuddy-frontend"
BACKEND = (
    "/api", "/k8s-api", "/k8s-proxy", "/k8s-ws", "/k8s-upload", "/k8s-download",
    "/mcp", "/mcp-subscriptions", "/v3/api-docs", "/healthz", "/readyz",
    "/version", "/status", "/metrics",
)


def route_paths(api="kubuddy"):
    def route(path, service):
        target = {"name": service, "port": {"number": 8080}}
        return {"path": path, "pathType": "Prefix", "backend": {"service": target}}

    return [route(path, api) for path in BACKEND] + [route("/", APP)]


def render(args):
    labels = {"app": APP}
    meta = {"name": APP, "namespace": args.namespace, "labels": labels}
    probe = {"httpGet": {"path": "/index.html", "port": "http"}, "timeoutSeconds": 3}
    container = {
        "name": APP, "image": args.image, "imagePullPolicy": "IfNotPresent",
        "ports": [{"name": "http", "containerPort": 8080}],
        "securityContext": {"allowPrivilegeEscalation": False, "readOnlyRootFilesystem": True,
                            "capabilities": {"drop": ["ALL"]}},
        "readinessProbe": {**probe, "periodSeconds": 5},
        "livenessProbe": {**probe, "periodSeconds": 15},
        "resources": {"requests": {"cpu": "20m", "memory": "32Mi"},
                      "limits": {"cpu": "500m", "memory": "128Mi"}},
        "volumeMounts": [{"name": "tmp", "mountPath": "/tmp"}],
    }
    spec = {
        "automountServiceAccountToken": False,
        "securityContext": {"runAsNonRoot": True, "runAsUser": 101, "runAsGroup": 101,
                            "fsGroup": 101, "seccompProfile": {"type": "RuntimeDefault"}},
        "containers": [container],
        "volumes": [{"name": "tmp", "emptyDir": {"sizeLimit": "16Mi"}}],
        "topologySpreadConstraints": [{
            "labelSelector": {"matchLabels": labels}, "maxSkew": 1,
            "topologyKey": "kubernetes.io/hostname", "whenUnsatisfiable": "ScheduleAnyway",
        }],
    }
    if args.pull_secret:
        spec["imagePullSecrets"] = [{"name": args.pull_secret}]
    deployment = {
        "apiVersion": "apps/v1", "kind": "Deployment", "metadata": meta,
        "spec": {
            "replicas": args.replicas, "minReadySeconds": 3,
            "strategy": {"type": "RollingUpdate", "rollingUpdate": {"maxSurge": 1, "maxUnavailable": 0}},
            "selector": {"matchLabels": labels},
            "template": {"metadata": {"labels": labels}, "spec": spec},
        },
    }
    service = {
        "apiVersion": "v1", "kind": "Service", "metadata": meta,
        "spec": {"selector": labels, "ports": [{"name": "http", "port": 8080, "targetPort": "http"}]},
    }
    resources = [deployment, service]
    if args.host:
        resources.append({
            "apiVersion": "networking.k8s.io/v1", "kind": "Ingress", "metadata": meta,
            "spec": {"ingressClassName": args.ingress_class,
                     "tls": [{"hosts": [args.host], "secretName": args.tls_secret}],
                     "rules": [{"host": args.host, "http": {"paths": route_paths(args.api_service)}}]},
        })
    return {"apiVersion": "v1", "kind": "List", "items": resources}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--image", required=True)
    p.add_argument("--namespace", default="kubuddy")
    p.add_argument("--api-service", default="kubuddy")
    p.add_argument("--replicas", type=int, default=2)
    p.add_argument("--pull-secret")
    p.add_argument("--host")
    p.add_argument("--ingress-class")
    p.add_argument("--tls-secret")
    a = p.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*(?::[0-9]+)?(?:/[a-z0-9][a-z0-9._-]*)+(?::[A-Za-z0-9_.-]+)?@sha256:[0-9a-f]{64}", a.image):
        p.error("expected repository@sha256:<64 lowercase hex digits>")
    if a.replicas < 1 or a.api_service == APP:
        p.error("set positive replicas and a distinct backend Service")
    ingress = (a.host, a.ingress_class, a.tls_secret)
    if any(ingress) and not all(ingress):
        p.error("pass host, ingress class and TLS secret together")
    print(json.dumps(render(a), indent=2))


if __name__ == "__main__":
    main()
