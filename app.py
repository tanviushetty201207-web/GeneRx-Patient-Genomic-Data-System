"""GeneRx backend: Flask + SQLite.
Run:  pip install flask  ->  python app.py  ->  open http://localhost:5000
"""
import os
import sqlite3
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "generx.db")

app = Flask(__name__, static_folder="static", static_url_path="")
app.secret_key = os.environ.get("SECRET_KEY", "change-this-secret")  # signs login cookies


# ---------- Database helpers ----------
def db():
    """One connection per request, closed automatically afterwards."""
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row            # rows behave like dicts
        g.db.execute("PRAGMA foreign_keys = ON")  # enforce foreign keys
    return g.db


@app.teardown_appcontext
def close_db(_):
    conn = g.pop("db", None)
    if conn:
        conn.close()


def init_db():
    """Create the database from schema.sql the first time the app runs."""
    if not os.path.exists(DB_PATH):
        conn = sqlite3.connect(DB_PATH)
        with open(os.path.join(BASE, "schema.sql")) as f:
            conn.executescript(f.read())
        conn.close()


def rows(sql, args=()):
    return [dict(r) for r in db().execute(sql, args).fetchall()]


def one(sql, args=()):
    r = db().execute(sql, args).fetchone()
    return dict(r) if r else None


def login_required(fn):
    """Block API calls from people who are not logged in."""
    @wraps(fn)
    def wrapper(*a, **kw):
        if "doctor_id" not in session:
            return jsonify(error="Please log in."), 401
        return fn(*a, **kw)
    return wrapper


def own_patient(pid):
    """A doctor can only see their own patients."""
    return one("SELECT * FROM patients WHERE patient_id=? AND doctor_id=?",
               (pid, session["doctor_id"]))


# ---------- Pages ----------
@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


# ---------- Auth ----------
@app.post("/api/register")
def register():
    d = request.get_json(force=True)
    name, email, pw = d.get("full_name", "").strip(), d.get("email", "").strip().lower(), d.get("password", "")
    if not name or "@" not in email or len(pw) < 8:
        return jsonify(error="Enter your name, a valid email and a password of 8+ characters."), 400
    if one("SELECT 1 FROM doctors WHERE email=?", (email,)):
        return jsonify(error="That email is already registered."), 409
    cur = db().execute("INSERT INTO doctors (full_name,email,password_hash) VALUES (?,?,?)",
                       (name, email, generate_password_hash(pw)))
    db().commit()
    session["doctor_id"] = cur.lastrowid
    return jsonify(full_name=name)


@app.post("/api/login")
def login():
    d = request.get_json(force=True)
    doc = one("SELECT * FROM doctors WHERE email=?", (d.get("email", "").strip().lower(),))
    if not doc or not check_password_hash(doc["password_hash"], d.get("password", "")):
        return jsonify(error="Email or password is wrong."), 401
    session["doctor_id"] = doc["doctor_id"]
    return jsonify(full_name=doc["full_name"])


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/me")
def me():
    if "doctor_id" not in session:
        return jsonify(error="Not logged in."), 401
    return jsonify(one("SELECT full_name FROM doctors WHERE doctor_id=?", (session["doctor_id"],)))


# ---------- Reference data and dashboard ----------
@app.get("/api/reference")
@login_required
def reference():
    return jsonify(
        genes=rows("SELECT * FROM genes ORDER BY symbol"),
        drugs=rows("SELECT * FROM drugs ORDER BY name"),
        guidelines=rows("""SELECT d.name AS drug, g.symbol AS gene, l.phenotype, l.action, l.recommendation
                           FROM drug_gene_guidelines l
                           JOIN drugs d ON d.drug_id = l.drug_id
                           JOIN genes g ON g.gene_id = l.gene_id
                           ORDER BY d.name, g.symbol"""))


@app.get("/api/stats")
@login_required
def stats():
    me_ = session["doctor_id"]
    return jsonify(
        patients=one("SELECT COUNT(*) n FROM patients WHERE doctor_id=?", (me_,))["n"],
        results=one("""SELECT COUNT(*) n FROM genomic_results r JOIN patients p USING(patient_id)
                       WHERE p.doctor_id=?""", (me_,))["n"],
        prescriptions=one("SELECT COUNT(*) n FROM prescriptions WHERE doctor_id=?", (me_,))["n"],
        recent_alerts=rows("""SELECT p.full_name AS patient, d.name AS drug, x.action, x.recommendation, x.created_at
                              FROM prescriptions x JOIN patients p USING(patient_id) JOIN drugs d USING(drug_id)
                              WHERE x.doctor_id=? AND x.action IN ('avoid','adjust','untested')
                              ORDER BY x.prescription_id DESC LIMIT 5""", (me_,)))


# ---------- Patients ----------
@app.get("/api/patients")
@login_required
def list_patients():
    return jsonify(rows("""SELECT p.*, (SELECT COUNT(*) FROM genomic_results r WHERE r.patient_id=p.patient_id) AS tests
                           FROM patients p WHERE doctor_id=? ORDER BY full_name""", (session["doctor_id"],)))


@app.post("/api/patients")
@login_required
def add_patient():
    d = request.get_json(force=True)
    if not d.get("full_name", "").strip() or not d.get("date_of_birth"):
        return jsonify(error="Patient name and date of birth are required."), 400
    cur = db().execute("INSERT INTO patients (doctor_id,full_name,date_of_birth,sex,phone) VALUES (?,?,?,?,?)",
                       (session["doctor_id"], d["full_name"].strip(), d["date_of_birth"],
                        d.get("sex") or None, d.get("phone")))
    db().commit()
    return jsonify(patient_id=cur.lastrowid), 201


@app.get("/api/patients/<int:pid>")
@login_required
def patient_detail(pid):
    p = own_patient(pid)
    if not p:
        return jsonify(error="Patient not found."), 404
    p["results"] = rows("""SELECT r.*, g.symbol FROM genomic_results r JOIN genes g USING(gene_id)
                           WHERE patient_id=? ORDER BY g.symbol""", (pid,))
    p["prescriptions"] = rows("""SELECT x.*, d.name AS drug FROM prescriptions x JOIN drugs d USING(drug_id)
                                 WHERE patient_id=? ORDER BY prescription_id DESC""", (pid,))
    return jsonify(p)


# ---------- Genomic data ----------
@app.post("/api/patients/<int:pid>/genomics")
@login_required
def save_genomics(pid):
    if not own_patient(pid):
        return jsonify(error="Patient not found."), 404
    d = request.get_json(force=True)
    if not (d.get("gene_id") and d.get("diplotype", "").strip() and d.get("phenotype")):
        return jsonify(error="Gene, diplotype and phenotype are required."), 400
    # Upsert: re-testing the same gene replaces the old result
    db().execute("""INSERT INTO genomic_results (patient_id,gene_id,diplotype,phenotype,test_date,lab_name)
                    VALUES (?,?,?,?,?,?)
                    ON CONFLICT(patient_id,gene_id) DO UPDATE SET diplotype=excluded.diplotype,
                    phenotype=excluded.phenotype, test_date=excluded.test_date, lab_name=excluded.lab_name""",
                 (pid, d["gene_id"], d["diplotype"].strip(), d["phenotype"], d.get("test_date"), d.get("lab_name")))
    db().commit()
    return jsonify(ok=True), 201


# ---------- Personalized prescription ----------
SEVERITY = {"standard": 0, "untested": 1, "adjust": 2, "avoid": 3}   # worst one wins


@app.post("/api/prescriptions")
@login_required
def prescribe():
    d = request.get_json(force=True)
    pid, drug_id = d.get("patient_id"), d.get("drug_id")
    if not own_patient(pid) or not drug_id:
        return jsonify(error="Choose a valid patient and drug."), 400

    # Which genes matter for this drug?
    genes = rows("""SELECT DISTINCT g.gene_id, g.symbol FROM drug_gene_guidelines l
                    JOIN genes g USING(gene_id) WHERE l.drug_id=?""", (drug_id,))
    action, notes = "standard", []
    for g_ in genes:
        res = one("SELECT phenotype FROM genomic_results WHERE patient_id=? AND gene_id=?", (pid, g_["gene_id"]))
        if not res:                                   # no test on file for a relevant gene
            this, text = "untested", f"No {g_['symbol']} result on file. Test before prescribing."
        else:
            rule = one("""SELECT action, recommendation FROM drug_gene_guidelines
                          WHERE drug_id=? AND gene_id=? AND phenotype=?""", (drug_id, g_["gene_id"], res["phenotype"]))
            this, text = (rule["action"], rule["recommendation"]) if rule else \
                ("standard", f"{g_['symbol']} {res['phenotype']}: standard dosing is appropriate.")
        notes.append(text)
        if SEVERITY[this] > SEVERITY[action]:
            action = this
    if not genes:
        notes.append("No gene guideline for this drug. Standard dosing.")

    recommendation = " ".join(notes)
    db().execute("""INSERT INTO prescriptions (patient_id,doctor_id,drug_id,dose,action,recommendation)
                    VALUES (?,?,?,?,?,?)""",
                 (pid, session["doctor_id"], drug_id, d.get("dose"), action, recommendation))
    db().commit()
    return jsonify(action=action, recommendation=recommendation), 201


init_db()
if __name__ == "__main__":
    app.run(debug=True)
