"""Safe, bounded subprocess runner for ngspice batch execution."""

from dataclasses import dataclass
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

MAX_LOG_BYTES = 16_384


@dataclass(frozen=True)
class NgspiceRunResult:
    """Bounded result of an ngspice batch execution."""

    available: bool
    succeeded: bool
    return_code: int | None
    timed_out: bool
    stdout_excerpt: str
    stderr_excerpt: str
    output_text: str | None


def is_ngspice_available() -> bool:
    """Return True if the ngspice binary is discoverable on PATH."""
    return shutil.which("ngspice") is not None


def _read_bounded(path: Path, limit: int = MAX_LOG_BYTES) -> str:
    if not path.exists():
        return ""
    with path.open("rb") as f:
        data = f.read(limit)
    return data.decode("utf-8", errors="replace")


def run_ngspice(
    netlist_text: str,
    output_filename: str = "sim_out.dat",
    timeout_s: float = 10.0,
) -> NgspiceRunResult:
    """Execute ngspice -b in an isolated temporary directory with bounded logs."""
    if not is_ngspice_available():
        return NgspiceRunResult(
            available=False,
            succeeded=False,
            return_code=None,
            timed_out=False,
            stdout_excerpt="",
            stderr_excerpt="ngspice executable not found.",
            output_text=None,
        )

    safe_env = {
        "PATH": os.environ.get("PATH", ""),
        "LC_ALL": "C",
    }

    with tempfile.TemporaryDirectory(prefix="cc_ngspice_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        cir_path = tmp_path / "circuit.cir"
        out_path = tmp_path / output_filename
        stdout_path = tmp_path / "stdout.log"
        stderr_path = tmp_path / "stderr.log"

        cir_path.write_text(netlist_text, encoding="utf-8")

        try:
            with stdout_path.open("wb") as out_f, stderr_path.open("wb") as err_f:
                proc = subprocess.run(
                    ["ngspice", "-b", str(cir_path)],
                    cwd=tmp_dir,
                    shell=False,
                    stdout=out_f,
                    stderr=err_f,
                    timeout=timeout_s,
                    env=safe_env,
                    check=False,
                )
        except subprocess.TimeoutExpired:
            return NgspiceRunResult(
                available=True,
                succeeded=False,
                return_code=None,
                timed_out=True,
                stdout_excerpt=_read_bounded(stdout_path),
                stderr_excerpt=_read_bounded(stderr_path),
                output_text=None,
            )

        stdout_excerpt = _read_bounded(stdout_path)
        stderr_excerpt = _read_bounded(stderr_path)
        output_text = (
            out_path.read_text(encoding="utf-8", errors="replace")
            if out_path.exists()
            else None
        )

        return NgspiceRunResult(
            available=True,
            succeeded=proc.returncode == 0 and output_text is not None,
            return_code=proc.returncode,
            timed_out=False,
            stdout_excerpt=stdout_excerpt,
            stderr_excerpt=stderr_excerpt,
            output_text=output_text,
        )
