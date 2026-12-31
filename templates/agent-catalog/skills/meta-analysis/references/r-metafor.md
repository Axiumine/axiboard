# Primary path: R with metafor

Use R whenever `Rscript` is available. Copy `assets/meta_analysis.R` from the folder of the SKILL.md
into the project, edit only the marked block, run it with `Rscript meta_analysis.R`, and report
`sessionInfo()` with the results. `clubSandwich` is needed for the three-level robust inference; ask
before installing any package.

Check the installed version first: `Rscript -e 'packageVersion("metafor")'` and compare with
`metafor.cran_version` in `facts.yaml`. Function names below are from the metafor reference pages
(https://wviechtb.github.io/metafor/reference/); if one is missing in the installed version,
read `?<function>` and do not guess.

## Core calls

```r
library(metafor)
dat <- escalc(measure = "SMD", m1i = m1i, sd1i = sd1i, n1i = n1i,
              m2i = m2i, sd2i = sd2i, n2i = n2i, data = dat)   # adds yi, vi
res <- rma(yi, vi, data = dat, method = "REML", test = "knha") # random effects
predict(res)                      # mu, CI, prediction interval (pi.lb, pi.ub)
confint(res)                      # CI for tau^2 and I^2 (Q-profile)
res_mod <- rma(yi, vi, mods = ~ dose + design, data = dat)      # meta-regression
regtest(res, model = "lm")        # classical Egger
regtest(res)                      # mixed-effects Egger (default)
funnel(res); forest(res)          # plots
leave1out(res); influence(res)    # sensitivity / influence
```

## Three-level (dependent effects within studies)

When a study contributes several effect sizes (multiple outcomes, time points, arms), the effects are not
independent. Use a multilevel model with effects nested in studies, then cluster-robust inference:

```r
dat$es_id <- seq_len(nrow(dat))
res3 <- rma.mv(yi, vi, random = ~ 1 | study/es_id, data = dat, method = "REML")
robust(res3, cluster = dat$study, clubSandwich = TRUE)   # CR2 small-sample correction
```

Sources: Konstantopoulos (2011) doi:10.1002/jrsm.35; Cheung (2014) doi:10.1037/a0032968.
If sampling errors within a study are correlated (same participants), build the V matrix with
`vcalc()` and an assumed within-study correlation, and report a sensitivity analysis over that value.
The Python fallback does not fit three-level models; say so rather than pooling dependent effects
as independent.

## Publication bias beyond Egger

| Method | R call | When |
|---|---|---|
| Egger / PET-PEESE | `regtest()` (PET-PEESE via `predictor="sei"` then `"vi"`) | k >= 10 |
| Selection models | `selmodel(res, type = "stepfun", steps = c(0.025))` | k >= ~20; sensitivity only |
| Robust Bayesian model averaging | package `RoBMA` (`RoBMA()`), see `facts.yaml: robma.cran_version` | when a Bayesian model-averaged bias adjustment is wanted; cite Bartos et al. (2022) doi:10.1002/jrsm.1594 |
| Trim-and-fill | `trimfill(res)` | report only as sensitivity; it is not a correction |

For SMDs, Egger-type tests are distorted because `vi` depends on `yi`; use a predictor that does not,
`sqrt(1/n1 + 1/n2)`, for example `rma(yi, vi, mods = ~ sqrt(1/n1i + 1/n2i), data = dat)` and test its slope
(Pustejovsky & Rodgers, 2019, doi:10.1002/jrsm.1332). In the Python fallback, add that value as a column and
pass it with `--mods`.
