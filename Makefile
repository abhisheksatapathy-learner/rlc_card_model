.PHONY: all test audit check regen cockpit excel clean

## Full propagate-and-revalidate sequence after a model.js DEFAULTS change
all: regen test cockpit check

## Regenerate derived data from model.js (run FIRST after any DEFAULTS change)
regen:
	node build/regen_reference.js

## Conservation + money-identity audits
test:
	node tests/audit.js
	node tests/audit2.js

## Cross-artifact drift check (JS vs Python vs builders vs shipped cockpit)
check:
	python3 tests/check_consistency.py

## Assemble the offline-hardened cockpit into dist/
cockpit:
	python3 build/assemble_cockpit.py

## Rebuild the Excel workbook (five ordered passes) — see README scope note
excel:
	python3 build/build_v2_p1.py
	python3 build/build_v2_p2.py
	python3 build/build_v2_p3.py
	python3 build/build_v2_p4.py
	python3 build/build_v2_p5.py

clean:
	rm -rf .build __pycache__ src/__pycache__ tests/__pycache__
