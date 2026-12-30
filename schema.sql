-- =====================================================================
-- GeneRx database (SQLite syntax; for MySQL change AUTOINCREMENT to
-- AUTO_INCREMENT and drop the PRAGMA line)
-- =====================================================================
PRAGMA foreign_keys = ON;

-- Doctors who log in to the system
CREATE TABLE doctors (
  doctor_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,            -- never store plain passwords
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Patients belong to the doctor who registered them
CREATE TABLE patients (
  patient_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id     INTEGER NOT NULL REFERENCES doctors(doctor_id),
  full_name     TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,            -- YYYY-MM-DD
  sex           TEXT CHECK (sex IN ('Female','Male','Other')),
  phone         TEXT,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Reference list of pharmacogenes (genes that change how drugs work)
CREATE TABLE genes (
  gene_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol      TEXT NOT NULL UNIQUE,       -- e.g. CYP2C19
  description TEXT
);

-- Genomic data: one result per patient per gene (re-testing updates it)
CREATE TABLE genomic_results (
  result_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  gene_id    INTEGER NOT NULL REFERENCES genes(gene_id),
  diplotype  TEXT NOT NULL,               -- star alleles, e.g. *1/*2
  phenotype  TEXT NOT NULL CHECK (phenotype IN
             ('Poor','Intermediate','Normal','Rapid','Ultra-rapid')),
  test_date  TEXT,
  lab_name   TEXT,
  UNIQUE (patient_id, gene_id)
);

-- Drugs we can prescribe
CREATE TABLE drugs (
  drug_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  drug_class TEXT
);

-- Rules: "if gene G has phenotype P, drug D needs this action".
-- No row for a combination means standard prescribing is fine.
CREATE TABLE drug_gene_guidelines (
  guideline_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  drug_id        INTEGER NOT NULL REFERENCES drugs(drug_id),
  gene_id        INTEGER NOT NULL REFERENCES genes(gene_id),
  phenotype      TEXT NOT NULL,
  action         TEXT NOT NULL CHECK (action IN ('adjust','avoid')),
  recommendation TEXT NOT NULL,
  UNIQUE (drug_id, gene_id, phenotype)
);

-- Every prescription keeps a copy of the recommendation shown at the time
CREATE TABLE prescriptions (
  prescription_id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id      INTEGER NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  doctor_id       INTEGER NOT NULL REFERENCES doctors(doctor_id),
  drug_id         INTEGER NOT NULL REFERENCES drugs(drug_id),
  dose            TEXT,
  action          TEXT NOT NULL,          -- standard | adjust | avoid | untested
  recommendation  TEXT NOT NULL,
  created_at      TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_results_patient ON genomic_results(patient_id);
CREATE INDEX idx_rx_patient      ON prescriptions(patient_id);

-- ---------------------------------------------------------------------
-- Seed data (simplified for learning; not a clinical reference)
-- IDs follow insert order: genes 1-5, drugs 1-6
-- ---------------------------------------------------------------------
INSERT INTO genes (symbol, description) VALUES
 ('CYP2C19','Liver enzyme that activates or clears many heart and mood drugs'),
 ('CYP2D6','Liver enzyme that processes opioids and antidepressants'),
 ('CYP2C9','Liver enzyme that clears warfarin'),
 ('SLCO1B1','Transporter that moves statins into the liver'),
 ('TPMT','Enzyme that breaks down thiopurine drugs');

INSERT INTO drugs (name, drug_class) VALUES
 ('Clopidogrel','Antiplatelet'), ('Codeine','Opioid'), ('Warfarin','Anticoagulant'),
 ('Simvastatin','Statin'), ('Azathioprine','Immunosuppressant'), ('Citalopram','Antidepressant');

-- (drug_id, gene_id, phenotype, action, recommendation)
INSERT INTO drug_gene_guidelines (drug_id, gene_id, phenotype, action, recommendation) VALUES
 (1,1,'Poor','avoid','Clopidogrel is poorly activated. Choose another antiplatelet such as prasugrel or ticagrelor.'),
 (1,1,'Intermediate','adjust','Reduced activation. Consider an alternative antiplatelet or closer monitoring.'),
 (2,2,'Poor','avoid','Codeine will give little pain relief. Choose a non-codeine pain medicine.'),
 (2,2,'Ultra-rapid','avoid','Codeine converts too fast and can cause toxicity. Avoid it.'),
 (2,2,'Intermediate','adjust','Pain relief may be reduced. Use label dose and review response.'),
 (3,3,'Poor','adjust','Warfarin clears slowly. Start with a much lower dose and check INR often.'),
 (3,3,'Intermediate','adjust','Start with a lower dose and check INR often.'),
 (4,4,'Poor','avoid','High risk of muscle damage. Avoid simvastatin or use a different statin.'),
 (4,4,'Intermediate','adjust','Use a lower simvastatin dose or a different statin.'),
 (5,5,'Poor','avoid','Severe bone marrow toxicity risk. Avoid, or give a drastically reduced dose.'),
 (5,5,'Intermediate','adjust','Start at 30 to 70 percent of the usual dose and monitor blood counts.'),
 (6,1,'Poor','adjust','Drug builds up. Use a lower maximum dose.'),
 (6,1,'Ultra-rapid','adjust','Drug may not work well. Consider a different antidepressant.');
