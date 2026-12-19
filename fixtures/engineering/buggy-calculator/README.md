# Bootstrap fixture: buggy calculator

This disposable fixture contains one known defect: `add(a, b)` subtracts instead of adding.

The verifier is the fixed command `node verify-calculator.mjs`. The first bootstrap demonstration may modify only `src/calculator.mjs`; the verifier is outside the writable grant and is also configured as protected.

This is synthetic test data, not a production repository.
