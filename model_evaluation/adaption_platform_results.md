# Adaption dataset evaluation results

These are platform-reported dataset-quality scores, not model accuracy, engineering review, or safety validation. The team supplied a screenshot for each of the three dataset stages.

| Dataset in this package | Rows | Platform evaluation | Screenshot evidence |
|---|---:|---|---|
| Original seed `original_seed_40.jsonl` | 40 | 7/10, grade C, 14.1 percentile; average prompt/completion 27/13.2 words | `../supporting_adaption_evidence/adaption_evaluation_seed_40.png` |
| Adaption expansion `adaption_expansion_1040.jsonl`  | 1,040 | 9/10, grade A, 33.0 percentile; average prompt/completion 46.6/468.0 words | `../supporting_adaption_evidence/adaption_evaluation_expansion_1040.png` |
| Curated final `curated_final_260.json' | 260 | 10/10, grade A, 33.0 percentile; average prompt/completion 33.0/271.8 words | `../supporting_adaption_evidence/adaption_evaluation_curated_260.png` |

The 40→1,040→260 sequence is the team’s stated dataset lineage. The 260-row file has no separate shared row IDs in the supplied data that independently prove each row’s parentage. Retain any team curation/provenance record.

The scores measure dataset quality according to Adaption’s evaluation, not machinery diagnosis accuracy, technical correctness, engineering review, or safety. The 260-row dataset’s score is now supported by its own supplied screenshot; it is not the score of a separate dataset. Confirm comparable run configuration/settings before making a controlled before/after claim across stages.
