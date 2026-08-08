.PHONY: all test audit check regen cockpit excel clean

PYTHON ?= python

## Full propagate-and-revalidate sequence after a model.js DEFAULTS change
all: regen test cockpit check

## Regenerate derived data from model.js (run FIRST after any DEFAULTS change)
regen:
	node build/regen_reference.js

## Conservation + money-identity audits
test:
	node tests/audit.js
	node tests/audit2.js
	node tests/reduction.js

## Cross-artifact drift check (JS vs Python vs builders vs shipped cockpit)
check:
	$(PYTHON) tests/check_consistency.py

## Assemble the offline-hardened cockpit into dist/
cockpit:
	$(PYTHON) build/assemble_cockpit.py

## Rebuild the Excel workbook (five ordered passes) — see README scope note
excel:
	$(PYTHON) build/build_v2_p1.py
	$(PYTHON) build/build_v2_p2.py
	$(PYTHON) build/build_v2_p3.py
	$(PYTHON) build/build_v2_p4.py
	$(PYTHON) build/build_v2_p5.py

clean:
	rm -rf .build __pycache__ src/__pycache__ tests/__pycache__
