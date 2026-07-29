"""Part 3: cohort Grid + monthly Engine (recursive buckets, EMI, both state machines)."""
import json
import pathlib as _pl
ROOT = _pl.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BUILD = ROOT / ".build"; BUILD.mkdir(exist_ok=True)
DIST = ROOT / "dist"; DIST.mkdir(exist_ok=True)
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter as gcl

JS = json.load(open(DATA / "js_reference.json"))
N = json.load(open(DATA / "named.json"))
NF = json.load(open(DATA / "named_funnel.json"))
T = 36
AR = "Arial"
BLACK = Font(name=AR, size=10); BOLD = Font(name=AR, size=10, bold=True)
H2 = Font(name=AR, size=11, bold=True); GRAY = Font(name=AR, size=9, color="7F7F7F")
HDR = PatternFill("solid", fgColor="D9E1F2")
NUM = '#,##0;(#,##0);"-"'; PCT = '0.0%'; DEC = '0.0000'

wb = load_workbook(BUILD / "wb2_part2.xlsx")
def w(ws, c, v, f=BLACK, fmt=None, fill=None, wrap=False):
    cell = ws[c]; cell.value = v; cell.font = f
    if fmt: cell.number_format = fmt
    if fill: cell.fill = fill
    if wrap: cell.alignment = Alignment(wrap_text=True, vertical="top")

# ---------- ORIGINATIONS on Engine helper cols first (need own/om per month) ----------
# We'll put originations + cohort aggregation on the Grid sheet, monthly recursion on Engine.

# ============================ GRID (cohort billed / active / loss / openSurv) ============================
gr = wb.create_sheet("Grid")
gr.column_dimensions["A"].width = 16
w(gr, "A1", "COHORT GRID — rows = calendar month, cols = origination cohort (all formulas)", H2)
# Row 2: cohort index; Row 3: own-base originations; Row 4: open-mkt; Row 5: total orig; Row 6: own share
w(gr, "A2", "Cohort #", BOLD); w(gr, "A3", "Own orig", BOLD); w(gr, "A4", "Open orig", BOLD)
w(gr, "A5", "Total orig", BOLD); w(gr, "A6", "Own share", BOLD)
for v in range(1, T + 1):
    c = gcl(1 + v); gr.column_dimensions[c].width = 11
    w(gr, f"{c}2", v, fmt="0")
    # own origination month v: poolOwn * hazOwn * rampO(v) * (1-hazOwn*ramp)^... -> recursive remaining
    # Implement remaining-pool recursion across cohorts in row 3 using a helper: remaining own before v.
# remaining-pool recursion needs helper rows. Put remaining-own in row 7, remaining-open in row 8 (start-of-month).
w(gr, "A7", "Rem own (pre)", BOLD); w(gr, "A8", "Rem open (pre)", BOLD)
for v in range(1, T + 1):
    c = gcl(1 + v); pc = gcl(v)  # previous col
    rampO = f"MIN(1,{v}/{N['ownRampMonths']})"
    w(gr, f"{c}7", f"={NF['poolOwn']}" if v == 1 else f"={pc}7-{pc}3", BLACK, fmt=NUM)
    w(gr, f"{c}3", f"={c}7*{N['hazOwn']}*{rampO}", BLACK, fmt=NUM)
    rampM = f"MIN(1,MAX(0,({v}-{N['omStart']}+1)/{N['omRampMonths']}))"
    w(gr, f"{c}8", f"={NF['poolOm']}" if v == 1 else f"={pc}8-{pc}4", BLACK, fmt=NUM)
    w(gr, f"{c}4", f"=IF({v}<{N['omStart']},0,{c}8*{N['hazOm']}*{rampM})", BLACK, fmt=NUM)
    w(gr, f"{c}5", f"={c}3+{c}4", BLACK, fmt=NUM)
    w(gr, f"{c}6", f"=IF({c}5=0,1,{c}3/{c}5)", BLACK, fmt=PCT)

# Blocks: BILLED (row 12..), ACTIVE (row 52..), OPENSURV (row 92..), LOSS (row 132..)
def block(title, hdr_row, kind):
    w(gr, f"A{hdr_row}", title, BOLD, fill=HDR)
    for m in range(1, T + 1):
        rr = hdr_row + m
        w(gr, f"A{rr}", m, fmt="0")
        for v in range(1, T + 1):
            c = gcl(1 + v)
            age = f"($A{rr}-{c}$2+1)"
            surv = f"(1-{N['churn']})^MAX(0,{age}-{N['churnStart']})"
            orig = f"{c}$5"
            actshare = f"INDEX(Curves!$B$3:$B$38,{age})"
            if kind == "active":
                expr = f"=IF($A{rr}<{c}$2,0,{orig}*{surv}*{actshare})"
            elif kind == "opensurv":
                expr = f"=IF($A{rr}<{c}$2,0,{orig}*{surv})"
            elif kind == "billed":
                expr = (f"=IF($A{rr}<{c}$2,0,{orig}*{surv}*{actshare}"
                        f"*INDEX(Curves!$C$3:$C$38,{age})*INDEX(Curves!$E$3:$E$38,{age})"
                        f"*INDEX(Curves!$G$3:$G$14,MOD($A{rr}-1,12)+1)*{N['demand']})")
            else:  # loss (terminal unit loss in pesos)
                bref = f"{gcl(1+v)}{11+m}"  # billed same cohort/month (billed block header row 11)
                ul = (f"({c}$6*{N['ulOwn']}+(1-{c}$6)*{N['ulOpen']})"
                      f"*INDEX(Curves!$D$3:$D$38,{age})*INDEX(Curves!$F$3:$F$38,$A{rr})*{N['lossMult']}")
                expr = f"=IF($A{rr}<{c}$2,0,{bref}*{ul})"
            w(gr, f"{c}{rr}", expr, BLACK, fmt=NUM)

block("BILLED (P)", 11, "billed")
block("ACTIVE (accts)", 51, "active")
block("OPEN SURVIVING (accts)", 91, "opensurv")
block("TERMINAL LOSS (P)", 131, "loss")

# monthly totals helper columns on Grid (col AZ.. far right) — sum each block row
tot_col = gcl(1 + T + 2)  # leave a gap
w(gr, f"{tot_col}11", "BILLEDsum", BOLD)
for m in range(1, T + 1):
    rB, rA, rO, rL = 11 + m, 51 + m, 91 + m, 131 + m
    rng = lambda base: f"{gcl(2)}{base}:{gcl(1+T)}{base}"
    w(gr, f"{tot_col}{rB}", f"=SUM({rng(rB)})", BLACK, fmt=NUM)
    w(gr, f"{gcl(2+T+2)}{rA}", f"=SUM({rng(rA)})", BLACK, fmt=NUM)
    w(gr, f"{gcl(3+T+2)}{rO}", f"=SUM({rng(rO)})", BLACK, fmt=NUM)
    w(gr, f"{gcl(4+T+2)}{rL}", f"=SUM({rng(rL)})", BLACK, fmt=NUM)
    # open-market billed (for fraud/payment proc)
    w(gr, f"{gcl(5+T+2)}{rB}", f"=SUMPRODUCT({rng(rB)},(1-{gcl(2)}$6:{gcl(1+T)}$6))", BLACK, fmt=NUM)
    w(gr, f"{gcl(6+T+2)}{rA}", f"=SUMPRODUCT({rng(rA)},(1-{gcl(2)}$6:{gcl(1+T)}$6))", BLACK, fmt=NUM)

GCOLS = {"billed": tot_col, "active": gcl(2+T+2), "opensurv": gcl(3+T+2),
         "loss": gcl(4+T+2), "billedOm": gcl(5+T+2), "activeOm": gcl(6+T+2),
         "orig_own_row": 3, "orig_om_row": 4, "orig_tot_row": 5}
json.dump(GCOLS, open(DATA / "gcols.json", "w"))
wb.save(BUILD / "wb2_part3.xlsx")
print("part3 saved (Grid). billed sum col:", tot_col)
