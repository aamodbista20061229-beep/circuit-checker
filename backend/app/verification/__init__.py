"""Independent ngspice export, execution, parsing, and verification."""

from app.verification.ngspice_exporter import NgspiceNetlistBundle, export_ngspice_netlist
from app.verification.ngspice_parser import (
    NgspiceACResult,
    NgspiceDCResult,
    NgspiceParseError,
    NgspiceTransientResult,
    parse_ac_output,
    parse_dc_output,
    parse_transient_output,
)
from app.verification.ngspice_runner import (
    NgspiceRunResult,
    is_ngspice_available,
    run_ngspice,
)
from app.verification.verifier import (
    QuantityComparison,
    VerificationReport,
    VerificationStatus,
    verify_ac,
    verify_dc,
    verify_transient,
)

__all__ = [
    "NgspiceACResult",
    "NgspiceDCResult",
    "NgspiceNetlistBundle",
    "NgspiceParseError",
    "NgspiceRunResult",
    "NgspiceTransientResult",
    "QuantityComparison",
    "VerificationReport",
    "VerificationStatus",
    "export_ngspice_netlist",
    "is_ngspice_available",
    "parse_ac_output",
    "parse_dc_output",
    "parse_transient_output",
    "run_ngspice",
    "verify_ac",
    "verify_dc",
    "verify_transient",
]
