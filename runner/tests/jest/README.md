# Feature suite of the Jest runner

Small projects run by stock Jest and by testoise, compared by what a user sees: output (without times), exit code, written files.

    bun run.ts [part of a case name]
    SHOW=1 ... prints both outputs; a difference is also left in .work/<case>/<step>.<out|err>.<jest|ours>

Known difference, left out of the `failures` case: for a failure inside a helper, Jest also lists the `describe` and `it.each` lines above it.
