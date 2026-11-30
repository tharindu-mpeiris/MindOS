#!/usr/bin/env python3
"""
MindOS — build everything and deploy it to Docker Desktop's Kubernetes cluster.

    code change -> build -> Docker image -> Docker Desktop -> Kubernetes -> http://localhost:3001

One file, standard library only. No cloud, no registry, no `docker push`:
Docker Desktop's Kubernetes node reads from the same local image store that
`docker build` writes to, so a freshly built image is available to the cluster
immediately.

USAGE
    python deploy.py                    build everything and deploy
    python deploy.py --only web         rebuild and redeploy one app (fastest)
    python deploy.py --skip-build       re-apply manifests without rebuilding
    python deploy.py --restart          force a rolling restart
    python deploy.py status             what is running, on which image tag
    python deploy.py logs --app api -f  tail logs
    python deploy.py down               stop the apps (keeps the database)
    python deploy.py down --all         delete everything, including the volume

REQUIREMENTS
    Docker Desktop running, with Kubernetes enabled
    (Settings -> Kubernetes -> Enable Kubernetes -> Apply & Restart)
    A filled-in .env in this folder (copy .env.example)
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
from datetime import datetime

# ── Configuration ───────────────────────────────────────────────────────────

ROOT = pathlib.Path(__file__).resolve().parent
NAMESPACE = "mindos-local"
IMAGE_PREFIX = "mindos"
CONTEXT = "docker-desktop"

APPS = ["api", "web", "ai", "worker"]

MANIFEST_DIR = ROOT / "infra" / "k8s" / "local"
RENDER_DIR = MANIFEST_DIR / ".rendered"

# Applied on every deploy, in this order. No image tag inside them.
INFRA_MANIFESTS = ["00-namespace.yaml", "10-postgres.yaml", "11-redis.yaml"]

# Carry a `__TAG__` placeholder that gets the current build tag substituted in.
APP_MANIFESTS = {
    "api": "30-api.yaml",
    "web": "31-web.yaml",
    "ai": "32-ai.yaml",
    "worker": "33-worker.yaml",
}
MIGRATE_MANIFEST = "20-migrate-job.yaml"

# Ports the LoadBalancer Services publish on localhost.
URLS = [("web", "http://localhost:3001"), ("api", "http://localhost:4000/api/health")]

# Values .env must actually contain before a deploy can work.
REQUIRED_ENV = [
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
    "GEMINI_API_KEY",
    "INTERNAL_SERVICE_TOKEN",
]

HOST_PORTS = [3001, 4000]


# ── Console output ──────────────────────────────────────────────────────────


def _supports_color() -> bool:
    if not sys.stdout.isatty() or os.environ.get("NO_COLOR"):
        return False
    if os.name == "nt":
        # Windows needs virtual-terminal processing turned on explicitly before
        # ANSI escapes render instead of printing as literal gibberish.
        try:
            import ctypes

            kernel32 = ctypes.windll.kernel32
            handle = kernel32.GetStdHandle(-11)
            mode = ctypes.c_uint32()
            if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
                return False
            return bool(kernel32.SetConsoleMode(handle, mode.value | 0x0004))
        except Exception:
            return False
    return True


COLOR = _supports_color()


def _c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if COLOR else text


def step(msg: str) -> None:
    print(_c("36;1", f"\n==> {msg}"), flush=True)


def ok(msg: str) -> None:
    print(_c("32", f"    OK  {msg}"), flush=True)


def info(msg: str) -> None:
    print(_c("90", f"    {msg}"), flush=True)


def warn(msg: str) -> None:
    print(_c("33", f"    !   {msg}"), flush=True)


class DeployError(Exception):
    """A failure with a message worth showing the user as-is."""


# ── Process helpers ─────────────────────────────────────────────────────────


def run(cmd: list[str], *, check: bool = True, quiet: bool = False, stdin: str | None = None) -> int:
    """Run a command, streaming its output straight through to the terminal."""
    # `quiet` hides chatty success output only. stderr always passes through, so
    # a failure still explains itself.
    proc = subprocess.run(
        cmd,
        cwd=ROOT,
        input=stdin,
        text=True,
        stdout=subprocess.DEVNULL if quiet else None,
        stderr=None,
    )
    if check and proc.returncode != 0:
        raise DeployError(f"command failed ({proc.returncode}): {' '.join(cmd)}")
    return proc.returncode


def capture(cmd: list[str]) -> tuple[int, str]:
    """Run a command and capture its combined output."""
    proc = subprocess.run(
        cmd, cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
    )
    return proc.returncode, proc.stdout.strip()


def kubectl(args: list[str], **kw) -> int:
    return run(["kubectl", "-n", NAMESPACE, *args], **kw)


def kubectl_out(args: list[str]) -> tuple[int, str]:
    return capture(["kubectl", "-n", NAMESPACE, *args])


# ── Prerequisites ───────────────────────────────────────────────────────────


def check_prereqs() -> None:
    step("Checking prerequisites")

    for tool in ("docker", "kubectl"):
        if shutil.which(tool) is None:
            raise DeployError(
                f"'{tool}' is not on PATH. Both ship with Docker Desktop — "
                "install it from https://www.docker.com/products/docker-desktop"
            )

    if capture(["docker", "info"])[0] != 0:
        raise DeployError(
            "Docker Desktop is not running. Start it and wait for the whale icon "
            "to stop animating, then try again."
        )
    ok("Docker Desktop is running")

    rc, ctx = capture(["kubectl", "config", "current-context"])
    if rc != 0 or not ctx:
        raise DeployError(
            "kubectl has no current context. Enable Kubernetes in Docker Desktop: "
            "Settings -> Kubernetes -> Enable Kubernetes -> Apply & Restart."
        )

    if ctx != CONTEXT:
        warn(f"kubectl context is '{ctx}', switching to '{CONTEXT}'")
        if capture(["kubectl", "config", "use-context", CONTEXT])[0] != 0:
            raise DeployError(
                f"No '{CONTEXT}' context found. Enable Kubernetes in Docker Desktop: "
                "Settings -> Kubernetes -> Enable Kubernetes -> Apply & Restart."
            )

    rc, out = capture(["kubectl", "get", "nodes", "--request-timeout=15s"])
    if rc != 0 or "Ready" not in out:
        raise DeployError(
            "The docker-desktop cluster is not responding.\n"
            "  Docker Desktop -> Settings -> Kubernetes -> tick 'Enable Kubernetes' -> Apply & Restart.\n"
            "  The first enable downloads the cluster images and takes 5-10 minutes."
        )
    ok(f"Kubernetes cluster reachable (context: {CONTEXT})")


def check_host_ports() -> None:
    """Warn when something outside the cluster already holds a published port.

    Docker Desktop binds LoadBalancer ports on localhost, so a stray `pnpm dev`
    or `docker compose up` wins the race and the Service is never reachable.
    """
    import socket

    for port in HOST_PORTS:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.4)
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                warn(f"Port {port} is already in use.")
                warn("  If that is ./run.ps1 or 'docker compose up', stop it first —")
                warn(f"  otherwise http://localhost:{port} will not reach the cluster.")


# ── Image tag ───────────────────────────────────────────────────────────────


def image_tag() -> str:
    """Build a tag that is NEW whenever the code might be.

    That freshness is the whole restart mechanism: Kubernetes rolls the pods
    because the image field in the Deployment changed.
    """
    version = "0.0.0"
    pkg = ROOT / "package.json"
    if pkg.exists():
        version = json.loads(pkg.read_text(encoding="utf-8")).get("version", version)

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")

    if shutil.which("git"):
        rc, sha = capture(["git", "rev-parse", "--short=8", "HEAD"])
        if rc == 0 and sha:
            dirty = capture(["git", "status", "--porcelain"])[1]
            # A dirty tree gets a timestamp too, so an uncommitted rebuild still
            # produces a new tag and still triggers a rollout.
            return f"{version}-{sha}-dirty-{stamp}" if dirty else f"{version}-{sha}"

    return f"{version}-{stamp}"


# ── Configuration into the cluster ──────────────────────────────────────────


def read_dotenv() -> dict[str, str]:
    path = ROOT / ".env"
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        values[key.strip()] = val.strip()
    return values


def sync_secret() -> None:
    """Push .env into the cluster as the `mindos-env` Secret.

    Every pod loads all of it via envFrom. The few values that must differ
    inside the cluster (DATABASE_URL, REDIS_URL, AI_SERVICE_URL point at
    localhost in .env) are overridden per-container in the manifests, where an
    explicit `env` entry beats the same key coming from `envFrom`.
    """
    env_path = ROOT / ".env"
    if not env_path.exists():
        raise DeployError(
            f".env not found at {env_path}\n"
            "  Create it with:  copy .env.example .env\n"
            "  then set GEMINI_API_KEY (free tier: https://aistudio.google.com/apikey)"
        )

    values = read_dotenv()
    missing = [k for k in REQUIRED_ENV if not values.get(k)]
    if missing:
        raise DeployError(
            f".env is missing a value for: {', '.join(missing)}\n"
            "  See .env.example for what each one is."
        )

    rc, yaml = capture(
        [
            "kubectl", "create", "secret", "generic", "mindos-env",
            "-n", NAMESPACE,
            f"--from-env-file={env_path}",
            "--dry-run=client", "-o", "yaml",
        ]
    )
    if rc != 0:
        raise DeployError(
            "Could not build the mindos-env Secret from .env — check that every "
            f"line is a plain KEY=value pair.\n{yaml}"
        )
    run(["kubectl", "apply", "-f", "-"], stdin=yaml, quiet=True)
    ok("Secret mindos-env synced from .env")


def sync_postgres_init() -> None:
    """Publish docker/postgres/init.sql as a ConfigMap.

    Same file the Compose setup mounts, so both paths create the identical
    extensions (pgvector, pg_trgm, uuid-ossp) instead of drifting apart.
    """
    init_sql = ROOT / "docker" / "postgres" / "init.sql"
    if not init_sql.exists():
        raise DeployError(f"Not found: {init_sql}")

    rc, yaml = capture(
        [
            "kubectl", "create", "configmap", "postgres-init",
            "-n", NAMESPACE,
            f"--from-file=init.sql={init_sql}",
            "--dry-run=client", "-o", "yaml",
        ]
    )
    if rc != 0:
        raise DeployError(f"Could not build the postgres-init ConfigMap.\n{yaml}")
    run(["kubectl", "apply", "-f", "-"], stdin=yaml, quiet=True)
    ok("ConfigMap postgres-init synced from docker/postgres/init.sql")


# ── Manifests ───────────────────────────────────────────────────────────────


def render(names: list[str], tag: str) -> list[pathlib.Path]:
    """Substitute __TAG__ and write the result to infra/k8s/local/.rendered.

    That folder is what actually gets applied, so it doubles as a record of
    exactly what Kubernetes received — handy when a rollout misbehaves.
    """
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    written = []
    for name in names:
        src = MANIFEST_DIR / name
        if not src.exists():
            raise DeployError(f"Manifest not found: {src}")
        dest = RENDER_DIR / name
        dest.write_text(src.read_text(encoding="utf-8").replace("__TAG__", tag), encoding="utf-8")
        written.append(dest)
    return written


def apply(paths: list[pathlib.Path]) -> None:
    for path in paths:
        run(["kubectl", "apply", "-f", str(path)], quiet=True)


# ── Build ───────────────────────────────────────────────────────────────────


def build_image(app: str, tag: str, dotenv: dict[str, str]) -> None:
    step(f"Building image: {IMAGE_PREFIX}/{app}:{tag}")
    started = time.time()

    if app == "web":
        # NEXT_PUBLIC_* are compiled into the browser bundle, so they have to be
        # build args. They point at the localhost ports the Services publish,
        # which is where the browser will actually look.
        cmd = [
            "docker", "build",
            "-f", "apps/web/Dockerfile",
            "-t", f"{IMAGE_PREFIX}/web:{tag}",
            "--build-arg", "NEXT_PUBLIC_API_URL=http://localhost:4000",
            "--build-arg", "NEXT_PUBLIC_WS_URL=ws://localhost:4000",
            "--build-arg",
            f"NEXT_PUBLIC_LOCAL_USER_NAME={dotenv.get('NEXT_PUBLIC_LOCAL_USER_NAME') or 'Demo User'}",
            "--build-arg",
            f"NEXT_PUBLIC_LIVEKIT_URL={dotenv.get('NEXT_PUBLIC_LIVEKIT_URL', '')}",
            ".",
        ]
    elif app == "ai":
        # Built from apps/ai: the FastAPI service has no workspace dependencies,
        # so the smaller context makes for a faster build.
        cmd = [
            "docker", "build",
            "-f", "apps/ai/Dockerfile",
            "-t", f"{IMAGE_PREFIX}/ai:{tag}",
            "apps/ai",
        ]
    else:
        cmd = [
            "docker", "build",
            "-f", f"apps/{app}/Dockerfile",
            "-t", f"{IMAGE_PREFIX}/{app}:{tag}",
            ".",
        ]

    try:
        run(cmd)
    except DeployError:
        raise DeployError(
            f"Docker build failed for '{app}'. The compiler error is in the output above."
        )
    ok(f"{app} built in {int(time.time() - started)}s")


def build_migrate_image(tag: str) -> None:
    step(f"Building image: {IMAGE_PREFIX}/migrate:{tag}")
    # The `migrate` stage of the API Dockerfile. Its layers were just built for
    # the API image, so this costs almost nothing.
    try:
        run(
            [
                "docker", "build",
                "-f", "apps/api/Dockerfile",
                "--target", "migrate",
                "-t", f"{IMAGE_PREFIX}/migrate:{tag}",
                ".",
            ]
        )
    except DeployError:
        raise DeployError("Docker build failed for the migration image.")
    ok("migrate built")


# ── Waiting and health ──────────────────────────────────────────────────────


def diagnose(app: str) -> None:
    """Explain a stalled rollout instead of leaving a bare timeout."""
    print(_c("33;1", f"\n--- Diagnostics for deployment/{app} ---"))

    print(_c("33", "\n[pods]"))
    kubectl(["get", "pods", "-l", f"app={app}", "-o", "wide"], check=False)

    print(_c("33", "\n[recent events]"))
    rc, out = kubectl_out(["get", "events", "--sort-by=.lastTimestamp"])
    print("\n".join(out.splitlines()[-15:]))

    print(_c("33", "\n[last 40 log lines]"))
    kubectl(
        ["logs", "-l", f"app={app}", "--tail=40", "--all-containers=true"], check=False
    )
    info(f"More detail:  kubectl describe pod -n {NAMESPACE} -l app={app}")


def wait_rollout(app: str, timeout: int = 300) -> None:
    info(f"waiting for rollout: {app}")
    rc = kubectl(
        ["rollout", "status", f"deployment/{app}", f"--timeout={timeout}s"], check=False
    )
    if rc != 0:
        diagnose(app)
        raise DeployError(f"Deployment '{app}' did not become ready within {timeout}s.")
    ok(f"{app} is ready")


def run_migrations(tag: str) -> None:
    step("Running database migrations")
    # Jobs are immutable, so the previous one has to go before this one lands.
    kubectl(["delete", "job", "mindos-migrate", "--ignore-not-found", "--wait=true"],
            check=False, quiet=True)
    apply(render([MIGRATE_MANIFEST], tag))

    # Polled rather than `kubectl wait`, so a failure is reported the moment it
    # happens instead of after the full timeout expires.
    deadline = time.time() + 420
    while time.time() < deadline:
        rc, out = kubectl_out(
            ["get", "job", "mindos-migrate", "-o",
             "jsonpath={.status.succeeded}|{.status.failed}"]
        )
        succeeded, _, failed = out.partition("|")
        if succeeded.strip():
            ok("Migrations applied")
            return
        if failed.strip() and int(failed.strip() or 0) >= 2:
            print(_c("31;1", "\n[migration log]"))
            kubectl(["logs", "job/mindos-migrate", "--tail=60", "--all-containers=true"],
                    check=False)
            raise DeployError("The Prisma migration Job failed. See the log above.")
        time.sleep(3)

    print(_c("31;1", "\n[migration log]"))
    kubectl(["logs", "job/mindos-migrate", "--tail=60", "--all-containers=true"], check=False)
    raise DeployError("The migration Job did not finish in time.")


# ── Commands ────────────────────────────────────────────────────────────────


def namespace_exists() -> bool:
    return capture(["kubectl", "get", "namespace", NAMESPACE])[0] == 0


def cmd_deploy(args: argparse.Namespace) -> None:
    started = time.time()
    check_prereqs()
    check_host_ports()

    apps = args.only or APPS
    tag = args.tag or image_tag()

    step("Resolving image tag")
    ok(f"tag:  {tag}")
    info(f"apps: {', '.join(apps)}")

    if RENDER_DIR.exists():
        shutil.rmtree(RENDER_DIR)

    # ── namespace, secrets, config ──
    step("Applying namespace and configuration")
    apply([MANIFEST_DIR / "00-namespace.yaml"])
    ok(f"Namespace {NAMESPACE}")
    sync_secret()
    sync_postgres_init()

    # ── data plane, applied early so it boots while images build ──
    step("Starting Postgres and Redis")
    apply([MANIFEST_DIR / n for n in INFRA_MANIFESTS[1:]])
    ok("Manifests applied (starting in the background)")

    # Migrations need the `migrate` image at this tag, and that image is built
    # from the API Dockerfile — so they only run when the API is being built.
    migrate = not args.skip_migrate and not args.skip_build and "api" in apps
    if not migrate:
        if args.skip_migrate:
            warn("Skipping migrations (--skip-migrate).")
        elif args.skip_build:
            warn("Skipping migrations: --skip-build means no migration image for this tag.")
        else:
            warn("Skipping migrations: --only does not include api.")

    # ── build ──
    if args.skip_build:
        step("Skipping image builds (--skip-build)")
    else:
        dotenv = read_dotenv()
        for app in apps:
            build_image(app, tag, dotenv)
        if migrate:
            build_migrate_image(tag)

    # ── data plane readiness ──
    step("Waiting for Postgres and Redis")
    wait_rollout("postgres", 300)
    wait_rollout("redis", 180)

    if migrate:
        run_migrations(tag)

    # ── deploy ──
    # The manifests carry a tag that changed this run, so `kubectl apply` is
    # itself the trigger for the rolling update. Nothing else is needed.
    step("Deploying to Kubernetes")
    rendered = render([APP_MANIFESTS[a] for a in apps], tag)
    apply(rendered)
    ok(f"Applied {len(rendered)} manifest(s) at tag {tag}")
    info(f"Rendered YAML: {RENDER_DIR}")

    if args.restart:
        step("Forcing a rolling restart (--restart)")
        for app in apps:
            kubectl(["rollout", "restart", f"deployment/{app}"], quiet=True)

    # ── health ──
    step("Waiting for health checks")
    for app in apps:
        wait_rollout(app, 300)

    show_status()
    print(_c("32;1", f"\nDeployed {tag} in {int(time.time() - started)}s."))
    info("Logs:    python deploy.py logs -f")
    info("Status:  python deploy.py status")
    info("Stop:    python deploy.py down")


def show_status() -> None:
    step("Deployment status")
    kubectl(
        ["get", "deployments", "-o",
         "custom-columns=NAME:.metadata.name,READY:.status.readyReplicas,"
         "WANT:.spec.replicas,IMAGE:.spec.template.spec.containers[0].image"],
        check=False,
    )
    step("Pods")
    kubectl(["get", "pods", "-o", "wide"], check=False)
    step("Services")
    kubectl(["get", "svc"], check=False)

    step("Open in your browser")
    for name, url in URLS:
        print(_c("32;1", f"    {name:<5} {url}"))


def cmd_status(args: argparse.Namespace) -> None:
    if not namespace_exists():
        warn(f"Namespace '{NAMESPACE}' does not exist — nothing is deployed yet.")
        info("Deploy with:  python deploy.py")
        return
    show_status()

    # Any pod that is not ready gets the recent events printed, so the reason is
    # visible without a second command.
    rc, out = kubectl_out(
        ["get", "pods", "-o",
         "jsonpath={range .items[*]}{.metadata.name}{\" \"}"
         "{.status.phase}{\" \"}{.status.containerStatuses[*].ready}{\"\\n\"}{end}"]
    )
    bad = [ln for ln in out.splitlines() if ln.strip() and ("false" in ln or "Running" not in ln)]
    step("Health")
    if not bad:
        ok("All pods are running and passing their readiness probes")
    else:
        warn("Some pods are not ready:")
        for line in bad:
            print(f"      {line}")
        print(_c("33", "\n[recent events]"))
        rc, ev = kubectl_out(["get", "events", "--sort-by=.lastTimestamp"])
        print("\n".join(ev.splitlines()[-15:]))


def cmd_logs(args: argparse.Namespace) -> None:
    if not namespace_exists():
        raise DeployError(
            f"Namespace '{NAMESPACE}' does not exist. Deploy first:  python deploy.py"
        )
    cmd = ["logs", f"--tail={args.tail}", "--all-containers=true", "--prefix=true"]
    if args.app == "all":
        cmd += ["-l", "app", "--max-log-requests=10"]
    else:
        cmd += ["-l", f"app={args.app}"]
    if args.follow:
        cmd.append("--follow")
    if args.previous:
        cmd.append("--previous")

    step(f"Logs: {args.app}")
    if args.follow:
        info("Ctrl+C to stop.")
    try:
        kubectl(cmd, check=False)
    except KeyboardInterrupt:
        pass


def cmd_down(args: argparse.Namespace) -> None:
    if not namespace_exists():
        info(f"Namespace '{NAMESPACE}' does not exist — nothing to stop.")
        return

    if args.all:
        warn(f"This deletes the '{NAMESPACE}' namespace and the Postgres volume with it.")
        warn("Everything in the local database will be permanently lost.")
        if not args.force:
            if input("    Type DELETE to confirm: ").strip() != "DELETE":
                info("Cancelled. Nothing was deleted.")
                return
        step(f"Deleting namespace {NAMESPACE}")
        run(["kubectl", "delete", "namespace", NAMESPACE, "--wait=true"])
        ok("Deleted. The next deploy starts from an empty database.")
        return

    targets = list(APPS) + (["postgres", "redis"] if args.include_data else [])
    step("Scaling down")
    for name in targets:
        # Scaled to zero rather than deleted, so the next deploy is an update
        # and `kubectl get deployments` still shows what exists.
        rc = kubectl(["scale", f"deployment/{name}", "--replicas=0"], check=False, quiet=True)
        ok(f"{name} stopped") if rc == 0 else info(f"{name} not found (skipped)")

    if not args.include_data:
        info("Postgres and Redis are still running. Add --include-data to stop them too.")
    info("Start again with:  python deploy.py")


# ── Entry point ─────────────────────────────────────────────────────────────


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="deploy.py",
        description="Build MindOS and deploy it to Docker Desktop Kubernetes.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = parser.add_subparsers(dest="command")

    p_deploy = sub.add_parser("deploy", help="build and deploy (default)")
    p_deploy.add_argument("--only", nargs="+", choices=APPS, metavar="APP",
                          help="rebuild and redeploy only these apps: api web ai worker")
    p_deploy.add_argument("--skip-build", action="store_true",
                          help="re-apply manifests without rebuilding images")
    p_deploy.add_argument("--skip-migrate", action="store_true",
                          help="do not run Prisma migrations")
    p_deploy.add_argument("--restart", action="store_true",
                          help="force a rolling restart even if the tag is unchanged")
    p_deploy.add_argument("--tag", help="use an explicit image tag")
    p_deploy.set_defaults(func=cmd_deploy)

    p_status = sub.add_parser("status", help="show what is running")
    p_status.set_defaults(func=cmd_status)

    p_logs = sub.add_parser("logs", help="tail logs")
    p_logs.add_argument("--app", default="all",
                        choices=[*APPS, "postgres", "redis", "all"])
    p_logs.add_argument("-f", "--follow", action="store_true")
    p_logs.add_argument("--tail", type=int, default=100)
    p_logs.add_argument("--previous", action="store_true",
                        help="the previous container's log — use this for CrashLoopBackOff")
    p_logs.set_defaults(func=cmd_logs)

    p_down = sub.add_parser("down", help="stop the stack")
    p_down.add_argument("--include-data", action="store_true",
                        help="also stop Postgres and Redis (the volume survives)")
    p_down.add_argument("--all", action="store_true",
                        help="delete the namespace AND the database volume")
    p_down.add_argument("--force", action="store_true", help="skip the confirmation prompt")
    p_down.set_defaults(func=cmd_down)

    # No subcommand (or only flags) means deploy — `python deploy.py` is the
    # command people will actually type.
    argv = sys.argv[1:]
    if not argv or (argv[0].startswith("-") and argv[0] not in ("-h", "--help")):
        argv = ["deploy", *argv]

    args = parser.parse_args(argv)

    try:
        args.func(args)
        return 0
    except DeployError as err:
        print(_c("31;1", f"\nFAILED: {err}"), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print(_c("33", "\nInterrupted."), file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
