"""Part 2: Curves, Funnel, and the live monthly Engine sheet."""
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
CURVES = json.load(open(DATA / "curves.json"))
N = json.load(open(DATA / "named.json"))
T = 36
AR = "Arial"
BLACK = Font(name=AR, size=10); BLUE = Font(name=AR, size=10, color="0000FF")
GREEN = Font(name=AR, size=10, color="008000"); BOLD = Font(name=AR, size=10, bold=True)
H2 = Font(name=AR, size=11, bold=True); GRAY = Font(name=AR, size=9, color="7F7F7F")
HDR = PatternFill("solid", fgColor="D9E1F2")
NUM = '#,##0;(#,##0);"-"'; PCT = '0.0%'; DEC = '0.0000'

wb = load_workbook(BUILD / "wb2_part1.xlsx")
def w(ws, c, v, f=BLACK, fmt=None, fill=None, wrap=False):
    cell = ws[c]; cell.value = v; cell.font = f
    if fmt: cell.number_format = fmt
    if fill: cell.fill = fill
    if wrap: cell.alignment = Alignment(wrap_text=True, vertical="top")
    return cell

# ============================ CURVES ============================
cu = wb.create_sheet("Curves")
cu.column_dimensions["A"].width = 8
heads = ["Age", "ActShare", "BilledShare", "LossMaturity", "AvgLimit", "CalRisk(byMonth)", "Season(byCalMo)",
         "EMI int factor (blended, by k)", "EMI prin factor (blended, by k)"]
for j, h in enumerate(heads):
    w(cu, f"{gcl(1+j)}2", h, BOLD, fill=HDR, wrap=True); cu.column_dimensions[gcl(1+j)].width = 15
for i in range(T):
    r = 3 + i; age = i + 1
    w(cu, f"A{r}", age, fmt="0")
    w(cu, f"B{r}", round(CURVES["act"][i], 4), BLUE, fmt=DEC)
    w(cu, f"C{r}", round(CURVES["bil"][i], 4), BLUE, fmt=DEC)
    w(cu, f"D{r}", round(CURVES["mat"][i], 4), BLUE, fmt=DEC)
    # avg limit ladder (two-segment with cap)
    w(cu, f"E{r}", f"={N['limElig']}*MIN({N['limCap']},{N['limStart']}*{N['limStep']}^INT(A{r}/{N['limFreq']}))+(1-{N['limElig']})*{N['limStart']}", BLACK, fmt=NUM)
    w(cu, f"F{r}", round(CURVES["cal"][i], 4), BLUE, fmt=DEC)
    if i < 12:
        w(cu, f"G{r}", round(CURVES["sea"][i], 4), BLUE, fmt=DEC)
# EMI blended factors (k=1..6) — computed from reducing-balance annuity, in cols H,I rows 3..8
w(cu, "K2", "annuity pay factor", BOLD)
w(cu, "K3", "3-mo"); w(cu, "L3", f"={N['emiRate']}/(1-(1+{N['emiRate']})^-3)", BLACK, fmt=DEC)
w(cu, "K4", "6-mo"); w(cu, "L4", f"={N['emiRate']}/(1-(1+{N['emiRate']})^-6)", BLACK, fmt=DEC)
w(cu, "M2", "b3"); w(cu, "N2", "i3"); w(cu, "O2", "p3"); w(cu, "P2", "b6"); w(cu, "Q2", "i6"); w(cu, "R2", "p6")
for k in range(1, 7):
    r = 2 + k
    w(cu, f"M{r}", "=1" if k == 1 else f"=M{r-1}-O{r-1}", BLACK, fmt=DEC)
    w(cu, f"N{r}", f"=IF({k}<=3,M{r}*{N['emiRate']},0)", BLACK, fmt=DEC)
    w(cu, f"O{r}", f"=IF({k}<=3,$L$3-N{r},0)", BLACK, fmt=DEC)
    w(cu, f"P{r}", "=1" if k == 1 else f"=P{r-1}-R{r-1}", BLACK, fmt=DEC)
    w(cu, f"Q{r}", f"=IF({k}<=6,P{r}*{N['emiRate']},0)", BLACK, fmt=DEC)
    w(cu, f"R{r}", f"=IF({k}<=6,$L$4-Q{r},0)", BLACK, fmt=DEC)
    w(cu, f"H{r}", f"={N['t3']}*N{r}+{N['t6']}*Q{r}", BLACK, fmt=DEC)   # blended interest factor for age k
    w(cu, f"I{r}", f"={N['t3']}*O{r}+{N['t6']}*R{r}", BLACK, fmt=DEC)   # blended principal factor for age k

# ============================ FUNNEL ============================
fu = wb.create_sheet("Funnel")
fu.column_dimensions["A"].width = 42
for c in "BC": fu.column_dimensions[c].width = 16
w(fu, "A1", "Funnel — lifetime pools and per-activated costs (all formulas from Inputs)", H2)
w(fu, "A3", "", BOLD); w(fu, "B3", "Own base", BOLD, fill=HDR); w(fu, "C3", "Open market", BOLD, fill=HDR)
def frow(r, label, own, om, fmt=NUM):
    w(fu, f"A{r}", label); w(fu, f"B{r}", own, GREEN, fmt=fmt)
    if om is not None: w(fu, f"C{r}", om, GREEN, fmt=fmt)
frow(4, "Total available base", f"={N['baseOwn']}", f"={N['baseOm']}")
frow(5, "Base -> activated conversion",
     f"={N['owApply']}*{N['owKyc']}*{N['owCredit']}*{N['owApprove']}*{N['owActivate']}",
     f"={N['omApply']}*{N['omKyc']}*{N['omCredit']}*{N['omApprove']}*{N['omActivate']}", fmt='0.00%')
frow(6, "Lifetime activated pool", "=B4*B5", "=C4*C5")
frow(7, "Applications per activated",
     f"=1/({N['owKyc']}*{N['owCredit']}*{N['owApprove']}*{N['owActivate']})",
     f"=1/({N['omKyc']}*{N['omCredit']}*{N['omApprove']}*{N['omActivate']})", fmt='0.00')
frow(8, "Bureau pulls per activated",
     f"=1/({N['owCredit']}*{N['owApprove']}*{N['owActivate']})",
     f"=1/({N['omCredit']}*{N['omApprove']}*{N['omActivate']})", fmt='0.00')
frow(9, "CAC per activated", f"={N['cacOwn']}",
     f"={N['costPerApp']}/({N['omKyc']}*{N['omCredit']}*{N['omApprove']}*{N['omActivate']})")
frow(10, "Bureau cost per activated", f"=B8*{N['bureau']}", f"=C8*{N['bureau']}")
frow(11, "All-in acquisition (CAC+bureau+KYC)", f"=B9+B10+{N['kyc']}", f"=C9+C10+{N['kyc']}")
NF = {"poolOwn": "Funnel!$B$6", "poolOm": "Funnel!$C$6", "cacOm": "Funnel!$C$9",
      "bureauOwn": "Funnel!$B$10", "bureauOm": "Funnel!$C$10", "cacOwnV": "Funnel!$B$9"}
json.dump(NF, open(DATA / "named_funnel.json", "w"))

wb.save(BUILD / "wb2_part2.xlsx")
print("part2 saved (Curves, Funnel)")
