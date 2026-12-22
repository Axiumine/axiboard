# Eval of the factory's prompts

The cases `test/factory-prompt-eval-real.test.js` gives a real model: `reviewPrompt` and `approvePrompt` with a change whose
right answer is known. `repo/` is the start of every repository; a case in `cases/` has `case.json` (the stage, the reviewer,
the item, the spec and what the model must answer), `base/` (more of the main branch) and `change/` (the files the job branch
writes). The tests of a fixture are `test/*.spec.js`, so that the suite of Axiboard does not run them; they pass with the
change, faults included, as the gate passed before a review.

`expect`: `answer` is the verdict; for a CHANGES, `file` and `defect` (text of the faulty line) say where a finding must
point, within 3 lines; the answer must use one
of `words`, in any case.
