#!/usr/bin/env python3
"""Exercise a real private tower authority; never print or export owner tokens."""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("binary", help="compiled skyscraper-arena-server executable")
parser.add_argument("--golden", type=Path)
args = parser.parse_args()
binary = Path(args.binary).resolve()
prefix = "/api/training/tower-m1a/sessions"
with socket.socket() as port_probe:
    port_probe.bind(("127.0.0.1", 0))
    port = port_probe.getsockname()[1]
root = f"http://127.0.0.1:{port}"
process = None


def request(path, token=None, *, body=None, post=False, status=200):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = Request(root + path, headers=headers,
                  data=json.dumps(body).encode() if body is not None else None,
                  method="POST" if post else "GET")
    try:
        response = urlopen(req, timeout=2)
    except HTTPError as exc:
        response = exc
    with response:
        assert response.code == status, (path, response.code, status)
        if path.startswith(prefix) and status != 404:
            assert response.headers["Cache-Control"] == "no-store"
        return json.load(response) if status < 400 else None


def start(enabled):
    global process
    process = subprocess.Popen([binary], env={
        **os.environ, "ARENA_DATA_DIR": directory, "ARENA_BIND_ADDR": "127.0.0.1",
        "ARENA_PORT": str(port), "ARENA_TOWER_TRIAL": "1" if enabled else "0",
        "ARENA_TOWER_STUDY": "1",
    }, stdout=subprocess.DEVNULL)
    until = time.monotonic() + 5
    while time.monotonic() < until:
        try:
            request("/health")
            return
        except OSError:
            assert process.poll() is None, "authority exited"
            time.sleep(.02)
    raise RuntimeError("authority didn't start")


def stop(hard=False):
    if process.poll() is None:
        (process.kill if hard else process.terminate)()
    process.wait(timeout=5)


def pose(snapshot):
    return snapshot["actors"][0]["pose"]


def trace_row(snapshot):
    p = pose(snapshot)
    return [snapshot["tick"], snapshot["opIndex"], p.get("segmentId"), p.get("connectorId"),
            p.get("supportId"), p.get("floorId"), p.get("slotId"), p["point"], snapshot["task"]["phase"]]


def operation(kind, slot, command_id, *, status=200, use=None):
    body = {"type": kind, "actorId": owner["actorId"], "slotId": slot,
            "clientCommandId": command_id}
    return request(path + "/operations", owner["token"] if use is None else use,
                   body=body, post=True, status=status)


def mine():
    return request(path + "/state", owner["token"])


def arrive(current, floor, slot, expected, *, restart=False):
    crossings = []
    stop_at = time.monotonic() + 65
    last = None
    while time.monotonic() < stop_at:
        row = trace_row(current)
        if row != last:
            trace.append(row)
            last = row
        p = pose(current)
        c = p.get("connectorId")
        if c and (not crossings or crossings[-1] != c):
            crossings.append(c)
        if restart and p.get("supportId") == "stairs-west/flight" and p["elapsedTicks"] == 2:
            frames["stair"] = current
            stop(hard=True)
            start(True)
            resumed = mine()
            assert resumed == current, "cold restore changed accepted movement state"
            restart = False
        if p["kind"] == "standing":
            assert not restart and crossings == expected, crossings
            assert (p["floorId"], p["slotId"]) == (floor, slot)
            return current
        time.sleep(.075)
        current = mine()
    raise RuntimeError(f"did not reach {slot}")


with tempfile.TemporaryDirectory(prefix="tower-trial-smoke-") as directory:
    trace, frames = [], {}
    try:
        start(False)
        request(prefix, post=True, status=404)
        public = request("/api/studies/tower/well-m0")
        stop()
        start(True)
        owner = request(prefix, post=True, status=201)
        other = request(prefix, post=True, status=201)
        path = prefix + "/" + owner["sessionId"]
        frames["start"] = start_state = owner["snapshot"]
        assert start_state["geometryHash"] == other["snapshot"]["geometryHash"]
        assert start_state["geometryHash"] != public["geometryHash"]
        assert start_state["mapInstanceId"] != other["snapshot"]["mapInstanceId"]
        request(path + "/state", status=401)
        request(path + "/state", other["token"], status=401)
        request("/api/sessions/" + owner["sessionId"] + "/state", owner["token"], status=404)
        operation("moveTo", "bridge-center", "intrusion", status=401, use=other["token"])
        operation("interact", "objective", "early", status=409)
        operation("moveTo", "lift-F2", "closed", status=409)
        frames["commandResponse"] = operation("moveTo", "bridge-center", "1")
        assert operation("moveTo", "bridge-center", "1")["opIndex"] == 1
        operation("moveTo", "W0", "1", status=409)
        operation("interact", "bridge-center", "busy", status=409)
        frames["bridge"] = arrive(frames["commandResponse"], "F1", "bridge-center",
                                 ["stairs-west", "bridge-west"], restart=True)
        stop(hard=True)
        start(True)
        assert mine() == frames["bridge"], "cold restore changed idle bridge state"
        assert operation("interact", "bridge-center", "2")["task"]["phase"] == "carry"
        frames["top"] = arrive(operation("moveTo", "objective", "3"), "F2", "objective",
                              ["bridge-east", "stairs-east"])
        assert operation("interact", "objective", "4")["task"]["phase"] == "filed"
        assert operation("interact", "objective", "4")["opIndex"] == 4
        operation("interact", "objective", "repeat", status=409)
        lamp = {"type":"setLampEnabled", "propId":"trial/lantern-01", "enabled":False,
                "clientCommandId":"5"}
        assert not request(path + "/operations", owner["token"], body=lamp, post=True)["placedProps"][0]["enabled"]
        arrive(operation("moveTo", "bridge-center", "6"), "F1", "bridge-center",
               ["stairs-east", "bridge-east"])
        final = arrive(operation("moveTo", "spawn-west", "7"), "F0", "spawn-west",
                       ["bridge-west", "stairs-west"])
        assert final["opIndex"] == 7 and final["task"]["phase"] == "filed"
        assert other["snapshot"] == request(prefix + "/" + other["sessionId"] + "/state", other["token"])
        assert public == request("/api/studies/tower/well-m0")
        if args.golden:
            for snap in frames.values():
                snap["mapInstanceId"] = "trial:golden:" + snap["geometryHash"]
            args.golden.write_text(json.dumps({"frames": frames, "trace": trace}, ensure_ascii=False,
                                              separators=(",", ":"), sort_keys=True) + "\n")
        print(json.dumps({"geometryHash": final["geometryHash"], "publicHash": public["geometryHash"],
                          "final": trace_row(final), "traceRows": len(trace)}))
    finally:
        if process:
            stop()
