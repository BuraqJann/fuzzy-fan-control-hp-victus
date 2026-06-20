"""
HP Victus Sugeno Fan Kontrol - Flask Web Sunucusu
==================================================
Bu sunucu, ../BulanıkMantık_Proje.ipynb notebook'undaki bulanık mantık
algoritmasını DOĞRUDAN OKUR ve Web aracılığıyla sunar:

  - Cell 2: trimf, trapmf (üyelik fonksiyonu primitifleri)
  - Cell 6: fuzzify_cpu/gpu/load + sugeno_inference (çıkarım motoru)
  - Cell 12: senaryolar (5 test senaryosu)

Notebook'taki kodu burada TEKRARLAMIYORUZ. Sunucu açılırken notebook'u
oku, ilgili hücreleri exec et, fonksiyonları kendi namespace'inde topla,
sonra HTTP endpoint'leri üzerinden frontend'e sun.

Tek yan-değişiklik: kullanıcı arayüzünde MF köşeleri sürüklenebildiği
için, notebook'taki sabit-parametreli `fuzzify_*` fonksiyonları her
inference çağrısı öncesi geçici olarak override edilir (monkey-patch).
Notebook'un sugeno_inference mantığı (MIN T-norm, ağırlıklı ortalama,
snap-to-100, power mode clamp) HİÇBİR DEĞİŞİKLİK olmadan kullanılır.

Çalıştırma:
    pip install -r requirements.txt
    python app.py
    -> http://127.0.0.1:5000
"""

import ast
import json
import re
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory


NOTEBOOK_PATH = Path(__file__).resolve().parent.parent / "BulanıkMantık_Proje.ipynb"


# ============================================================================
# NOTEBOOK YÜKLEME
# ============================================================================

def _strip_colab_annotations(code: str) -> str:
    """`# @param ...` ve `# @title ...` Colab UI yorumlarını sök."""
    return re.sub(r"#\s*@(?:param|title)[^\n]*", "", code)


def _strip_after(code: str, marker: str) -> str:
    """`marker` satırından sonrasını kes (cell sonundaki print/run bloğunu atmak için)."""
    idx = code.find(marker)
    return code if idx == -1 else code[:idx]


def load_notebook():
    """
    Notebook'u oku, sadece algoritma içeren hücreleri (2 ve 6) exec et,
    cell-12'yi (senaryolar) AST için string olarak sakla.

    Cell 4 (matplotlib display), Cell 8 (ipywidgets), Cell 10 (3D plot)
    bilinçli olarak ATLANIR — bunlar yan etki üreten görsel hücreler,
    web servisinin onlara ihtiyacı yok.
    """
    with open(NOTEBOOK_PATH, encoding="utf-8") as f:
        nb = json.load(f)

    namespace = {"__name__": "__nb_loaded__"}
    cell6_source = ""
    cell12_source = ""

    code_cell_idx = -1
    for cell in nb["cells"]:
        if cell["cell_type"] != "code":
            continue
        code_cell_idx += 1
        code = "".join(cell["source"])

        if code_cell_idx == 0:
            # Cell 2: trimf, trapmf, vec versiyonları
            exec(code, namespace)
        elif code_cell_idx == 2:
            # Cell 6: trimf/trapmf'in iyileştirilmiş versiyonları + fuzzify_* + sugeno_inference
            code = _strip_colab_annotations(code)
            code = _strip_after(code, "# --- SİSTEMİ ÇALIŞTIR")
            exec(code, namespace)
            cell6_source = code
        elif code_cell_idx == 5:
            # Cell 12: senaryolar listesi (pandas/IPython display'i atla, sadece liste)
            cell12_source = code

    required = ["trimf", "trapmf", "fuzzify_cpu", "fuzzify_gpu", "fuzzify_load", "sugeno_inference"]
    missing = [name for name in required if name not in namespace]
    if missing:
        raise RuntimeError(f"Notebook'tan şu fonksiyonlar yüklenemedi: {missing}")

    return namespace, cell6_source, cell12_source


def extract_default_mf_params(cell6_source: str) -> dict:
    """
    AST ile fuzzify_cpu/gpu/load fonksiyonlarındaki trimf/trapmf çağrılarından
    MF parametrelerini çıkar. Notebook'taki değerler tek doğru kaynaktır.
    """
    tree = ast.parse(cell6_source)
    result = {}
    for node in ast.walk(tree):
        if not (isinstance(node, ast.FunctionDef) and node.name.startswith("fuzzify_")):
            continue
        var_key = node.name[len("fuzzify_"):]  # 'cpu', 'gpu', 'load'
        result[var_key] = {}
        for sub in ast.walk(node):
            if isinstance(sub, ast.Return) and isinstance(sub.value, ast.Dict):
                for key_node, val_node in zip(sub.value.keys, sub.value.values):
                    if not (isinstance(key_node, ast.Constant) and isinstance(val_node, ast.Call)):
                        continue
                    label = key_node.value
                    # trimf(temp, a, b, c) veya trapmf(temp, a, b, c, d)
                    # ilk argüman temp/load -> atla
                    values = []
                    for arg in val_node.args[1:]:
                        if isinstance(arg, ast.Constant) and isinstance(arg.value, (int, float)):
                            values.append(arg.value)
                        elif isinstance(arg, ast.UnaryOp) and isinstance(arg.op, ast.USub):
                            values.append(-arg.operand.value)
                    result[var_key][label] = values
    return result


def extract_test_scenarios(cell12_source: str) -> list:
    """Cell 12'deki `senaryolar` Python listesini AST ile çıkar."""
    if not cell12_source:
        return []
    tree = ast.parse(cell12_source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            if isinstance(target, ast.Name) and target.id == "senaryolar":
                raw_list = ast.literal_eval(node.value)
                # Türkçe anahtarları frontend formatına dönüştür
                return [{
                    "id": i + 1,
                    "name": s["Senaryo"],
                    "cpu":  s["CPU"],
                    "gpu":  s["GPU"],
                    "load": s["Yük"],
                    "mode": s["Mod"],
                } for i, s in enumerate(raw_list)]
    return []


# ============================================================================
# YÜKLE
# ============================================================================
NB, _CELL6_SRC, _CELL12_SRC = load_notebook()
trimf = NB["trimf"]
trapmf = NB["trapmf"]
notebook_sugeno_inference = NB["sugeno_inference"]

DEFAULT_PARAMS = extract_default_mf_params(_CELL6_SRC)
TEST_SCENARIOS = extract_test_scenarios(_CELL12_SRC)
UNIVERSE = {"cpu": (30, 100), "gpu": (30, 90), "load": (0, 100)}


# ============================================================================
# INFERENCE WRAPPER (notebook'un sugeno_inference'ını custom MF ile çağır)
# ============================================================================

def _eval_mf(value, params):
    if len(params) == 3:
        return trimf(value, *params)
    return trapmf(value, *params)


def _make_fuzzify(mf_params, var_key):
    def fuzzify(value):
        return {label: _eval_mf(value, p) for label, p in mf_params[var_key].items()}
    return fuzzify


def sugeno_inference(cpu, gpu, load, mode, mf_params=None):
    """
    Notebook'un sugeno_inference'ını çağırır. Eğer kullanıcı arayüzünden
    özel mf_params geldiyse, NB namespace'indeki fuzzify_* fonksiyonlarını
    geçici olarak override eder (notebook'un sugeno_inference fonksiyonu
    fuzzify_*'i NB.__globals__ üzerinden okur).
    """
    if mf_params is None:
        mf_params = DEFAULT_PARAMS

    NB["fuzzify_cpu"]  = _make_fuzzify(mf_params, "cpu")
    NB["fuzzify_gpu"]  = _make_fuzzify(mf_params, "gpu")
    NB["fuzzify_load"] = _make_fuzzify(mf_params, "load")

    raw, rounded, final, active_rules, clamped, msg = notebook_sugeno_inference(cpu, gpu, load, mode)

    # Notebook 'koşullar' Türkçe anahtarı kullanıyor, frontend ASCII bekliyor
    rules = []
    for r in active_rules:
        rules.append({
            "kosullar": r.get("koşullar", r.get("kosullar", "")),
            "w":     float(r["w"]),
            "z_rpm": int(r["z_rpm"]),
        })

    return {
        "raw_rpm":     float(raw),
        "rounded_rpm": int(rounded),
        "final_rpm":   int(final),
        "active_rules": rules,
        "clamped":   bool(clamped),
        "clamp_msg": msg or "",
        "fuzz": {
            "cpu":  {k: float(v) for k, v in NB["fuzzify_cpu"](cpu).items()},
            "gpu":  {k: float(v) for k, v in NB["fuzzify_gpu"](gpu).items()},
            "load": {k: float(v) for k, v in NB["fuzzify_load"](load).items()},
        },
    }


def membership_curves(mf_params=None):
    if mf_params is None:
        mf_params = DEFAULT_PARAMS
    result = {}
    for var, (lo, hi) in UNIVERSE.items():
        x = list(range(lo, hi + 1))
        curves = {label: [_eval_mf(xi, p) for xi in x] for label, p in mf_params[var].items()}
        result[var] = {"x": x, "curves": curves, "params": mf_params[var]}
    return result


def surface_grid(load, mode, mf_params=None, step=5):
    if mf_params is None:
        mf_params = DEFAULT_PARAMS
    cpu_range = list(range(30, 101, step))
    gpu_range = list(range(30, 91, step))
    rpm_matrix = []
    for gpu in gpu_range:
        row = [sugeno_inference(cpu, gpu, load, mode, mf_params)["final_rpm"] for cpu in cpu_range]
        rpm_matrix.append(row)
    return {"cpu_grid": cpu_range, "gpu_grid": gpu_range, "rpm_matrix": rpm_matrix}


def run_scenarios(mf_params=None):
    results = []
    for s in TEST_SCENARIOS:
        res = sugeno_inference(s["cpu"], s["gpu"], s["load"], s["mode"], mf_params)
        results.append({
            **s,
            "raw_rpm":    res["raw_rpm"],
            "final_rpm":  res["final_rpm"],
            "rule_count": len(res["active_rules"]),
            "clamped":    res["clamped"],
            "clamp_msg":  res["clamp_msg"],
        })
    return results


def parameter_sweep(cpu, gpu, load, mode, mf_params, var, label, idx,
                    sweep_min=None, sweep_max=None, step=1.0):
    """
    Tek bir MF parametresini süpürerek RPM çıkışındaki değişimi hesaplar.
    Hassasiyet (sensitivity) analizi grafiği için.

    sweep_min/max verilmediyse evrensel kümenin tamamı kullanılır.
    """
    if mf_params is None:
        mf_params = DEFAULT_PARAMS

    if var not in UNIVERSE:
        raise ValueError(f"Bilinmeyen değişken: {var}")
    universe_lo, universe_hi = UNIVERSE[var]
    if sweep_min is None:
        sweep_min = universe_lo
    if sweep_max is None:
        sweep_max = universe_hi
    sweep_min = max(universe_lo, float(sweep_min))
    sweep_max = min(universe_hi, float(sweep_max))

    current_value = mf_params[var][label][idx]

    param_values, raw_rpms, final_rpms = [], [], []

    v = sweep_min
    while v <= sweep_max + 1e-9:
        # Derin kopya - aslı bozulmasın
        mf_copy = json.loads(json.dumps(mf_params))
        mf_copy[var][label][idx] = v
        try:
            res = sugeno_inference(cpu, gpu, load, mode, mf_copy)
            param_values.append(round(v, 3))
            raw_rpms.append(res["raw_rpm"])
            final_rpms.append(res["final_rpm"])
        except Exception:
            pass
        v += step

    return {
        "var": var,
        "label": label,
        "idx": idx,
        "current_value": current_value,
        "param_values": param_values,
        "raw_rpms": raw_rpms,
        "final_rpms": final_rpms,
    }


# ============================================================================
# FLASK
# ============================================================================
app = Flask(__name__, static_folder="static", static_url_path="/static")


@app.route("/")
def index():
    return send_from_directory("static", "index.html")


@app.route("/api/defaults", methods=["GET"])
def api_defaults():
    return jsonify({
        "mf_params": DEFAULT_PARAMS,
        "universe": UNIVERSE,
        "scenarios": TEST_SCENARIOS,
        "source_notebook": NOTEBOOK_PATH.name,
    })


@app.route("/api/inference", methods=["POST"])
def api_inference():
    data = request.get_json()
    return jsonify(sugeno_inference(
        float(data["cpu"]), float(data["gpu"]), float(data["load"]),
        data["mode"], data.get("mf_params", DEFAULT_PARAMS),
    ))


@app.route("/api/membership_curves", methods=["POST"])
def api_membership_curves():
    data = request.get_json() or {}
    return jsonify(membership_curves(data.get("mf_params", DEFAULT_PARAMS)))


@app.route("/api/surface", methods=["POST"])
def api_surface():
    data = request.get_json()
    return jsonify(surface_grid(
        float(data.get("load", 50)),
        data.get("mode", "Balanced"),
        data.get("mf_params", DEFAULT_PARAMS),
        int(data.get("step", 5)),
    ))


@app.route("/api/scenarios", methods=["POST"])
def api_scenarios():
    data = request.get_json() or {}
    return jsonify(run_scenarios(data.get("mf_params", DEFAULT_PARAMS)))


@app.route("/api/parameter_sweep", methods=["POST"])
def api_parameter_sweep():
    data = request.get_json()
    return jsonify(parameter_sweep(
        cpu=float(data["cpu"]),
        gpu=float(data["gpu"]),
        load=float(data["load"]),
        mode=data["mode"],
        mf_params=data.get("mf_params", DEFAULT_PARAMS),
        var=data["var"],
        label=data["label"],
        idx=int(data["idx"]),
        sweep_min=data.get("sweep_min"),
        sweep_max=data.get("sweep_max"),
        step=float(data.get("step", 1.0)),
    ))


# ============================================================================
# BAŞLAT
# ============================================================================
if __name__ == "__main__":
    print("=" * 64)
    print("  HP Victus Bulanık Sugeno - Web Arayüzü")
    print(f"  Algoritma kaynağı: {NOTEBOOK_PATH.name}")
    print(f"  Yüklenen MF set sayısı: {sum(len(v) for v in DEFAULT_PARAMS.values())}")
    print(f"  Yüklenen test senaryosu: {len(TEST_SCENARIOS)}")
    # Sanity check: notebook ile birebir aynı sonuç
    sanity = sugeno_inference(40, 85, 90, "Balanced")
    assert sanity["final_rpm"] == 3400, f"Notebook ile uyumsuz! {sanity['final_rpm']}"
    print(f"  Sanity (CPU=40,GPU=85,Yük=90,Balanced): {sanity['final_rpm']} RPM (notebook ile uyumlu)")
    print("=" * 64)
    print("  Tarayıcı: http://127.0.0.1:5000")
    print("  Durdur:   Ctrl+C")
    print("=" * 64)
    app.run(debug=False, host="127.0.0.1", port=5000)
