# NAVISENSE Dashboard Demo

## What we built

We built this dashboard to demonstrate how NAVISENSE can present synthetic marine-machinery sensor scenarios to a human reviewer. It combines scenario selection and playback, sensor context, trend views, a guided walkthrough, and an AI assessment panel.

The dashboard uses synthetic examples. It is not connected to a ship, physical sensors, or a live monitoring system. Its charts and simulated traces are for demonstration only; they are not measured machinery behavior or validated alarm limits.

## Run the dashboard

The server uses Python’s standard library; no extra Python packages are required. Use Python 3.10 or later.

1. Open a terminal or PowerShell window in this `dashboard` folder—the folder containing `server.py`.
2. Start the server:

   - Windows: `python server.py`
   - macOS/Linux: `python3 server.py`

3. Keep the terminal open and visit <http://localhost:8000> in a browser.
4. Stop the server with `Ctrl+C`.

By default, the server listens only on the computer where it is running. To let teammates on the same trusted network open it, start it with `--host 0.0.0.0`, then have them visit the host computer’s local IP address on port 8000. Keep the server running during the demo.

## Demo features

- Select and play the supplied synthetic machinery scenarios.
- Use the guided walkthrough for a normal reference, gradual synthetic change, critical synthetic case, and limitations.
- Explore generated steady, gradual-ramp, step-change, and sensor-dropout traces.
- View sensor values and supplied units, nominal ranges, scenario notes, and source labels.
- Compare demo traces with supplied simulation trigger fields. Those fields have not been engineering-validated and are not safe/unsafe thresholds.
- View stored example assessments when available, or request a live Ollama baseline assessment.

## Model connection

The live dashboard path uses local Ollama with `qwen3.5:4b`, the baseline model. Ollama must be running on the same computer as the dashboard server, and that model must be available there. The dashboard labels saved responses as precomputed and live responses as baseline inference.

The separately trained MLX LoRA adapter is not connected to this dashboard. The available model reports show the baseline at 110/110 valid responses, 5.45% exact fault-label accuracy, and 20.00% exact severity accuracy. The adapter produced 105/110 valid responses, 0% exact fault-label accuracy, and 2.08% exact severity accuracy. These strict exact-match results use synthetic cases; no responses received human review, and they do not establish real-world diagnostic performance.

## Dataset evaluation context

The Adaption screenshots supplied with the project report:

| Dataset stage | Rows | Score | Grade | Percentile |
|---|---:|---:|---|---:|
| Original seed | 40 | 7/10 | C | 14.1% |
| Adaption expansion | 1,040 | 9/10 | A | 33.0% |
| Curated final | 260 | 10/10 | A | 33.0% |

These scores measure Adaption’s dataset-quality assessment. They are not model-accuracy, engineering-correctness, or safety scores. See the three evaluation screenshots in the submission package’s `supporting_adaption_evidence/` folder and the summary in `../model_evaluation/adaption_platform_results.md`.

## Limitations

All scenario readings, labels, and trends shown here are synthetic. The dashboard does not receive live vessel data. Some generated traces use supplied nominal-band midpoints and scenario endpoints because continuous measurements were not provided. Source severity labels and simulation trigger fields are unvalidated; the interface does not claim they indicate safe or unsafe operation.

Use the prototype only to demonstrate the project workflow. A qualified marine-engineering review is needed before making technical or operational claims.
