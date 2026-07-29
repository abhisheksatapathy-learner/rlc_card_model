"""
Build RLC_Model_v2.xlsx — regenerated from the audited JS/portfolio model.
Live formula engine (recalculates on input change) + locked JS reference for cross-check.
Every parameter matches model.js DEFAULTS exactly.
"""
import json
import pathlib as _pl
ROOT = _pl.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BUILD = ROOT / ".build"; BUILD.mkdir(exist_ok=True)
DIST = ROOT / "dist"; DIST.mkdir(exist_ok=True)
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter as gcl
from openpyxl.worksheet.datavalidation import DataValidation

JS = json.load(open(DATA / "js_reference.json"))
CURVES = json.load(open(DATA / "curves.json"))
T = 36
AR = "Arial"
BLUE = Font(name=AR, size=10, color="0000FF")
BLACK = Font(name=AR, size=10)
GREEN = Font(name=AR, size=10, color="008000")
BOLD = Font(name=AR, size=10, bold=True)
H1 = Font(name=AR, size=13, bold=True)
H2 = Font(name=AR, size=11, bold=True)
GRAY = Font(name=AR, size=9, color="7F7F7F")
HDR = PatternFill("solid", fgColor="D9E1F2")
YEL = PatternFill("solid", fgColor="FFFF00")
NUM = '#,##0;(#,##0);"-"'
PCT = '0.0%'; PCT2 = '0.00%'; DEC = '0.00'

wb = Workbook()

def w(ws, c, v, f=BLACK, fmt=None, fill=None, wrap=False):
    cell = ws[c]; cell.value = v; cell.font = f
    if fmt: cell.number_format = fmt
    if fill: cell.fill = fill
    if wrap: cell.alignment = Alignment(wrap_text=True, vertical="top")
    return cell

# ============================ INPUTS ============================
ip = wb.active; ip.title = "Inputs"
ip.column_dimensions["A"].width = 44
for c in "BCD": ip.column_dimensions[c].width = 16
w(ip, "A1", "INPUTS — blue cells are editable; the model recalculates live", H1)
w(ip, "A2", "Every value matches the audited simulation model. Column labels in the P&L/Model tabs reference these cells.", GRAY)

rows = [
 ("SEC", "Pricing"),
 ("fee", "Processing fee per cycle", 0.08, PCT),
 ("pen", "Penalty rate / month", 0.08, PCT),
 ("retro", "Retroactive catch-up months (0=forward)", 0.0, DEC),
 ("ichg", "Issuer share of QRPh MDR (memo, 0.1% floor)", 0.001, PCT2),
 ("floatm", "Float months funded", 1.2, DEC),
 ("SEC", "EMI conversion"),
 ("emiRate", "EMI monthly rate (reducing)", 0.03, PCT),
 ("convFee", "Conversion fee (financed)", 0.05, PCT),
 ("t3", "3-month tenor share", 0.45, PCT),
 ("plannedEmi", "Planned-EMI share of good statements", 0.10, PCT),
 ("dPl", "Default rate — planned EMIs", 0.04, PCT),
 ("dCu", "Default rate — cure-path EMIs", 0.12, PCT),
 ("SEC", "Credit loss dial"),
 ("ulOwn", "Unit loss — own base", 0.025, PCT),
 ("ulOpen", "Unit loss — open market", 0.04, PCT),
 ("lossMult", "Loss multiplier (stress)", 1.0, DEC),
 ("SEC", "Delinquency resolution"),
 ("phiC", "Terminal share curing (full pay)", 0.42, PCT),
 ("phiE", "Terminal share curing via EMI", 0.18, PCT),
 ("hzC", "Monthly cure hazard", 0.22, PCT),
 ("hzE", "Monthly EMI-conversion hazard", 0.09, PCT),
 ("rec", "Recovery rate on charge-offs", 0.08, PCT),
 ("recLag", "Recovery lag (months)", 6, "0"),
 ("SEC", "Funnel — own base"),
 ("baseOwn", "Total available base", 4000000, NUM),
 ("owApply", "Base -> applied", 0.18, PCT),
 ("owKyc", "Applied -> KYC passed", 0.92, PCT),
 ("owCredit", "KYC -> credit check passed", 0.50, PCT),
 ("owApprove", "Credit check -> approved", 0.82, PCT),
 ("owActivate", "Approved -> activated", 0.86, PCT),
 ("hazOwn", "Monthly take-up of remaining pool", 0.055, PCT),
 ("ownRampMonths", "Ramp-up months (M1->full)", 6, "0"),
 ("cacOwn", "Marketing cost per activated", 75, NUM),
 ("SEC", "Funnel — open market"),
 ("baseOm", "Total available base", 8000000, NUM),
 ("omApply", "Base -> applied", 0.14, PCT),
 ("omKyc", "Applied -> KYC passed", 0.72, PCT),
 ("omCredit", "KYC -> credit check passed", 0.40, PCT),
 ("omApprove", "Credit check -> approved", 0.58, PCT),
 ("omActivate", "Approved -> activated", 0.68, PCT),
 ("hazOm", "Monthly take-up of remaining pool", 0.05, PCT),
 ("omStart", "Launch month", 6, "0"),
 ("omRampMonths", "Ramp-up months after launch", 12, "0"),
 ("costPerApp", "Marketing cost per application", 120, NUM),
 ("bureau", "TransUnion per credit check", 60, NUM),
 ("SEC", "Usage, limits & retention"),
 ("demand", "Demand multiplier", 1.0, DEC),
 ("churn", "Voluntary churn / month", 0.012, PCT),
 ("churnStart", "Churn starts after month", 4, "0"),
 ("limStart", "Starting limit", 5000, NUM),
 ("limStep", "CLI step per quarterly review", 1.25, DEC),
 ("limElig", "CLI eligibility share", 0.50, PCT),
 ("limFreq", "Review frequency (months)", 3, "0"),
 ("limCap", "Maximum limit", 20000, NUM),
 ("SEC", "Variable & direct costs"),
 ("cof", "Cost of funds (annual)", 0.07, PCT),
 ("buf", "Liquidity buffer factor", 1.05, DEC),
 ("svc", "Servicing / active / month", 22, NUM),
 ("txnCost", "Cost per transaction", 3, DEC),
 ("txnPer", "Transactions / active / month", 4, DEC),
 ("collRate", "Collections % of delinquent", 0.035, PCT),
 ("instapay", "Payment proc / open-mkt active", 9, NUM),
 ("kyc", "Onboarding & KYC per account", 55, NUM),
 ("fraudOwn", "Fraud % of billed — own", 0.001, PCT2),
 ("fraudOm", "Fraud % of billed — open", 0.004, PCT2),
 ("SEC", "Fixed opex"),
 ("fxStart", "Fixed / month at launch", 4000000, NUM),
 ("fxEnd", "Fixed / month at scale", 12000000, NUM),
 ("fxRamp", "Ramp months", 24, "0"),
 ("SEC", "Taxes"),
 ("grt", "Gross receipts tax", 0.05, PCT),
 ("cit", "Corporate income tax", 0.25, PCT),
 ("SEC", "ECL coverage (statutory)"),
 ("ecl1", "Coverage — 1 mo delinquent", 0.25, PCT),
 ("ecl2", "Coverage — 2 mo", 0.45, PCT),
 ("ecl3", "Coverage — 3 mo", 0.60, PCT),
 ("ecl4", "Coverage — 4 mo", 0.75, PCT),
 ("ecl5", "Coverage — 5 mo", 0.85, PCT),
 ("ecl6", "Coverage — 6 mo", 0.92, PCT),
 ("eclEmi", "Coverage — EMI book", 0.06, PCT),
 ("eclFloat", "Coverage — performing float", 0.01, PCT),
]
NAMED = {}   # key -> cell address for formula references
r = 4
for item in rows:
    if item[0] == "SEC":
        w(ip, f"A{r}", item[1], H2, fill=HDR); w(ip, f"B{r}", "", fill=HDR)
        w(ip, f"C{r}", "", fill=HDR); w(ip, f"D{r}", "", fill=HDR); r += 1; continue
    key, label, val, fmt = item
    w(ip, f"A{r}", label)
    w(ip, f"B{r}", val, BLUE, fmt=fmt)
    NAMED[key] = f"Inputs!$B${r}"
    r += 1
# derived helper cell: 6-month tenor share
w(ip, f"A{r}", "6-month tenor share (derived)"); w(ip, f"B{r}", f"=1-{NAMED['t3']}", BLACK, fmt=PCT)
NAMED["t6"] = f"Inputs!$B${r}"

json.dump(NAMED, open(DATA / "named.json", "w"))
wb.save(BUILD / "wb2_part1.xlsx")
print("part1 saved; NAMED keys:", len(NAMED))
