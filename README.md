# GeneRx – Patient Genomic Data Storage and Personalized Prescription System

About the Project

GeneRx is a web-based application designed to store patient genomic information and support personalized prescription decisions based on genetic results.

The system allows doctors to manage patient records, store genomic test results and view drug-gene guidelines.

Objectives

- Store and manage patient information.
- Maintain genomic test results.
- Provide drug and gene reference information.
- Generate prescription recommendations based on available genomic results.
- Help demonstrate the concept of pharmacogenomics.

Features

- Doctor registration and login.
- Patient management.
- Genomic data storage.
- Drug and gene reference guide.
- Personalized prescription recommendations.
- Dashboard with patient and prescription statistics.

Technologies Used

Component| Technology
Frontend| HTML, CSS, JavaScript
Backend| Python (Flask)
Database| SQLite
Password Security| Werkzeug

Project Structure

GeneRx/
│
├── app.py
├── schema.sql
├── requirements.txt
├── .gitignore
├── README.md
│
└── static/
    ├── index.html
    ├── app.js
    └── style.css

Installation and Execution

1. Install Python.

2. Install the required package:
   
   "pip install -r requirements.txt"

3. Run the application:
   
   "python app.py"

4. Open the following address in your browser:
   
   "http://localhost:5000"

Database

The project uses SQLite to store doctor accounts, patient details, genomic results, drug information, drug-gene guidelines and prescriptions.

The database is initialized using the "schema.sql" file.

Important Disclaimer

This is an educational project. The included drug-gene guidelines are simplified examples for learning purposes and must not be used for actual medical diagnosis or treatment decisions.

Project Team

Add the names of all group members here.

Academic Project

Developed as part of an academic DBMS mini-project.
