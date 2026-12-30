/* GeneRx frontend (plain JavaScript, no framework) */
const $ = (s) => document.querySelector(s);
const PHENO = ["Poor", "Intermediate", "Normal", "Rapid", "Ultra-rapid"];   // order of the spectrum bar
let ref = { genes: [], drugs: [], guidelines: [] };                         // reference data from the server

// Escape text before putting it into HTML (stops injected scripts)
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Talk to the Flask API; throws an Error with the server's message on failure
async function api(path, method = "GET", body) {
  const res = await fetch("/api" + path, {
    method, headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "show" + (bad ? " bad" : "");
  setTimeout(() => (t.className = ""), 3000);
}

// Run an async action and show any error as a toast
const safe = (fn) => async (e) => {
  e?.preventDefault?.();
  try { await fn(e); } catch (err) { toast(err.message, true); }
};

// Read all fields of a form into an object
const formData = (form) => Object.fromEntries(new FormData(form));

/* ---------- Navigation ---------- */
function show(name) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== name));
  document.querySelectorAll("[data-nav]").forEach((a) =>
    a.classList.toggle("on", a.dataset.nav === name || (name === "patient" && a.dataset.nav === "patients")));
  ({ dashboard: loadDashboard, patients: loadPatients, reference: loadReference })[name]?.().catch((e) => toast(e.message, true));
}
document.querySelectorAll("[data-nav]").forEach((a) =>
  a.addEventListener("click", (e) => { e.preventDefault(); show(a.dataset.nav); }));

/* ---------- Login and register ---------- */
let registering = false;
$("#authSwitch").onclick = () => {
  registering = !registering;
  $("#nameRow").hidden = !registering;
  $("#authBtn").textContent = registering ? "Create account" : "Log in";
  $("#authSwitch").textContent = registering ? "Already registered? Log in" : "New here? Create a doctor account";
};
$("#authForm").onsubmit = safe(async (e) => {
  const user = await api(registering ? "/register" : "/login", "POST", formData(e.target));
  await enter(user.full_name);
});
$("#logout").onclick = safe(async () => { await api("/logout", "POST"); location.reload(); });

async function enter(name) {
  $("#auth").hidden = true; $("#app").hidden = false;
  $("#who").textContent = "Dr. " + name;
  ref = await api("/reference");
  show("dashboard");
}

/* ---------- Dashboard ---------- */
async function loadDashboard() {
  const s = await api("/stats");
  $("#dashboard").innerHTML = `
    <h1>Dashboard</h1>
    <div class="stats">
      <div><strong>${s.patients}</strong>patients</div>
      <div><strong>${s.results}</strong>genomic results</div>
      <div><strong>${s.prescriptions}</strong>prescriptions</div>
    </div>
    <h2>Recent prescriptions that need attention</h2>
    ${s.recent_alerts.length ? `<div class="table-wrap"><table>
      <tr><th>Patient</th><th>Drug</th><th>Advice</th><th>Why</th></tr>
      ${s.recent_alerts.map((a) => `<tr><td>${esc(a.patient)}</td><td>${esc(a.drug)}</td>
        <td><span class="tag ${a.action}">${a.action}</span></td><td>${esc(a.recommendation)}</td></tr>`).join("")}
    </table></div>` : `<p class="empty">Nothing to review. Warnings appear here when a prescription needs a dose change or a different drug.</p>`}`;
}

/* ---------- Patient list and add form ---------- */
async function loadPatients() {
  const list = await api("/patients");
  $("#patients").innerHTML = `
    <h1>Patients</h1>
    ${list.length ? `<div class="table-wrap"><table><tr><th>Name</th><th>Date of birth</th><th>Sex</th><th>Gene tests</th></tr>
      ${list.map((p) => `<tr class="click" tabindex="0" data-id="${p.patient_id}">
        <td>${esc(p.full_name)}</td><td>${esc(p.date_of_birth)}</td><td>${esc(p.sex || "")}</td><td>${p.tests}</td></tr>`).join("")}
    </table></div>` : `<p class="empty">No patients yet. Add your first patient below.</p>`}
    <h2>Add a patient</h2>
    <form id="pForm" class="panel"><div class="row">
      <label>Full name <input name="full_name" required></label>
      <label>Date of birth <input name="date_of_birth" type="date" required></label>
      <label>Sex <select name="sex"><option value="">Not stated</option><option>Female</option><option>Male</option><option>Other</option></select></label>
      <label>Phone <input name="phone" type="tel"></label>
    </div><button class="btn">Save patient</button></form>`;
  document.querySelectorAll("tr.click").forEach((tr) => {
    const open = () => openPatient(tr.dataset.id).catch((e) => toast(e.message, true));
    tr.onclick = open; tr.onkeydown = (e) => e.key === "Enter" && open();
  });
  $("#pForm").onsubmit = safe(async (e) => {
    const r = await api("/patients", "POST", formData(e.target));
    toast("Patient saved."); await openPatient(r.patient_id);
  });
}

/* ---------- One patient: genomic results + prescriptions ---------- */
// Five-segment bar; the segment matching the patient's phenotype is raised and labeled
const spectrum = (ph) => `
  <div><div class="spectrum">${PHENO.map((p, i) => `<span class="c${i} ${p === ph ? "on" : ""}"></span>`).join("")}</div>
  <div class="spectrum-labels">${PHENO.map((p) => `<span class="${p === ph ? "on" : ""}">${p}</span>`).join("")}</div></div>`;

async function openPatient(id, advice = null) {
  const p = await api("/patients/" + id);
  show("patient");
  $("#patient").innerHTML = `
    <button class="link" id="back">Back to patients</button>
    <h1>${esc(p.full_name)}</h1>
    <p class="muted">Born ${esc(p.date_of_birth)}${p.sex ? ", " + esc(p.sex) : ""}${p.phone ? ", " + esc(p.phone) : ""}</p>

    <h2>Genomic results</h2>
    <div class="panel">${p.results.length ? p.results.map((r) => `
      <div class="gene-row"><div><strong>${esc(r.symbol)}</strong><small class="mono">${esc(r.diplotype)}</small>
        <small>${esc(r.test_date || "")} ${esc(r.lab_name || "")}</small></div>${spectrum(r.phenotype)}</div>`).join("")
      : `<p class="empty">No genomic results yet. Add the first result below.</p>`}
    </div>
    <form id="gForm" class="panel"><div class="row">
      <label>Gene <select name="gene_id">${ref.genes.map((g) => `<option value="${g.gene_id}">${esc(g.symbol)}</option>`).join("")}</select></label>
      <label>Diplotype <input name="diplotype" placeholder="*1/*2" required></label>
      <label>Metabolizer type <select name="phenotype">${PHENO.map((x) => `<option ${x === "Normal" ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label>Test date <input name="test_date" type="date"></label>
      <label>Lab <input name="lab_name"></label>
    </div><button class="btn">Save result</button></form>

    <h2>Prescribe</h2>
    <form id="rxForm" class="panel"><div class="row">
      <label>Drug <select name="drug_id">${ref.drugs.map((d) => `<option value="${d.drug_id}">${esc(d.name)} (${esc(d.drug_class)})</option>`).join("")}</select></label>
      <label>Dose and schedule <input name="dose" placeholder="75 mg once daily"></label>
    </div><button class="btn">Check and prescribe</button>
    ${advice ? `<div class="advice ${advice.action}"><span class="tag ${advice.action}">${advice.action}</span> ${esc(advice.recommendation)}</div>` : ""}
    </form>

    <h2>Prescription history</h2>
    ${p.prescriptions.length ? `<div class="table-wrap"><table><tr><th>Date</th><th>Drug</th><th>Dose</th><th>Advice</th></tr>
      ${p.prescriptions.map((x) => `<tr><td>${esc(x.created_at.slice(0, 10))}</td><td>${esc(x.drug)}</td><td>${esc(x.dose || "")}</td>
        <td><span class="tag ${x.action}">${x.action}</span> ${esc(x.recommendation)}</td></tr>`).join("")}</table></div>`
      : `<p class="empty">No prescriptions yet.</p>`}`;

  $("#back").onclick = () => show("patients");
  $("#gForm").onsubmit = safe(async (e) => {
    await api(`/patients/${id}/genomics`, "POST", formData(e.target));
    toast("Result saved."); await openPatient(id);
  });
  $("#rxForm").onsubmit = safe(async (e) => {
    const out = await api("/prescriptions", "POST", { ...formData(e.target), patient_id: id });
    await openPatient(id, out);              // reload and show the advice under the form
  });
}

/* ---------- Drug and gene guide ---------- */
async function loadReference() {
  $("#reference").innerHTML = `
    <h1>Drug and gene guide</h1>
    <p class="muted">The rules GeneRx uses. A drug and metabolizer type that is not listed uses standard dosing.</p>
    <div class="table-wrap"><table><tr><th>Drug</th><th>Gene</th><th>Metabolizer type</th><th>Advice</th></tr>
    ${ref.guidelines.map((g) => `<tr><td>${esc(g.drug)}</td><td>${esc(g.gene)}</td><td>${esc(g.phenotype)}</td>
      <td><span class="tag ${g.action}">${g.action}</span> ${esc(g.recommendation)}</td></tr>`).join("")}</table></div>`;
}

/* ---------- Start: skip login if the session cookie is still valid ---------- */
api("/me").then((u) => enter(u.full_name)).catch(() => {});
