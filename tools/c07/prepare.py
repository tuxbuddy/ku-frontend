"""Reconstruct the offline UI inputs from three pinned public review files."""
import argparse
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
UPSTREAM = {
    "deploy/scripts/ci/b08/sample.json": "0694c69a83ac4f808800117e246048a320480ad33a374c58fd6eea4db68f5646",
    "kubuddy-service/scripts/review/c04/handoffs.json": "c2c2e683690bed5b7acfbde2194cfadba3940c071e4d8ab792f8c97204794b52",
    "manage-service/scripts/review/c04/result.json": "b6df19a9e0d8ea6270daa564b8a45061ec21c96db71c5f47bae428b5d61b054e",
}
DENIALS = {
    "unbound": "manage-registration", "ambiguous": "manage-ambiguous", "expired": "expired",
    "rebuilt": "recreated", "revoked": "revoked", "moved": "manage-moved", "stopped": "stopped",
    "replay": "already-consumed", "unavailable": "retry-after-loss", "unknown": "unknown-account",
    "short-id": "manage-short-id", "history": "manage-historical_read", "wrong-site": "manage-different-site",
}


def inputs(root):
    for name, digest in UPSTREAM.items():
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("unexpected upstream version: " + name)
        yield json.loads(data)


def build(base, ku, manage):
    items, receipts = [], []
    for row in base["cases"]:
        key, expected = row["case"], row["expected"]
        selected, = (r for r in ku["positive"] if r["case"] == key)
        receipt, = (r for r in manage["positive"] if r["trace"] == selected["audit"][-1]["trace"])
        q, result = selected["selector"], receipt["result"]
        site = base["sites"][row["site"]]
        node = site["hosts"][expected["node"]]
        for k in ("namespace", "registration", "root_uid", "replica_set_uid", "pod_uid"):
            if q[k] != expected[k]:
                raise ValueError(k)
        window = [row["start_ns"], row["node"]["at_ns"], row["end_ns"]]
        if (result["display"] != "matched" or result["at_ns"] != window[1] or q["anchor"] != site["anchor"]
                or [q[k] for k in ("from_ns", "at_ns", "until_ns")] != window
                or result["host"] != node["host_ref"] or result["container_id"] != expected["container_id"]
                or result["delta_throttled"] != row["node"]["nr_throttled"] - row["before"]["nr_throttled"]):
            raise ValueError(key)
        # Preserve nanoseconds in JS. Only the test archive contains these synthetic values.
        source = {k: str(v) if k.endswith("_ns") else v for k, v in q.items()}
        items.append(dict(case=key, cluster=row["site"], pod=expected["pod"], selection=source))
        receipts.append(dict(selection=source, evidence=result["evidence"], host=result["host"],
                             instance=result["container_id"], delta=result["delta_throttled"]))
    for name in DENIALS.values():
        refused, = (r for r in manage["denied"] if r["case"] == name)
        if refused["result"] != {"display": "unavailable"}:
            raise ValueError(name)
    # The receiver's order cannot identify an observation.
    return dict(objects=items, replies=receipts[::-1], denied=list(DENIALS))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("workspace", type=Path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    data = build(*inputs(args.workspace))
    raw = json.dumps(data, indent=2)
    if "`" in raw or "$" in raw:
        raise ValueError("unexpected fixture literal")
    expected = "const fixture = JSON.parse(String.raw`" + raw + "`);\n"
    path = HERE / "fixture.js"
    if args.write:
        path.write_text(expected)
    if path.read_text() != expected:
        raise ValueError("browser fixture differs")
    print(len(data["objects"]), "observations,", len(data["denied"]), "unavailable paths")


if __name__ == "__main__":
    main()
