.DEFAULT_GOAL := check

export NODE_IMAGE SHELLCHECK_IMAGE
export CHECK_ADMISSION CHECK_TIMEOUT_SECONDS CHECK_CPUS CHECK_MEMORY CHECK_NOFILE CHECK_SCRATCH_SIZE CHECK_WORK_SIZE CHECK_TMP_SIZE

.PHONY: check lint test build e2e pack

check:
	@./tests/container/check-stock

lint build:
	@./tests/container/check-stock $@

# ARGS passes Vitest arguments, such as ARGS="src/rect.test.ts".
test:
	@./tests/container/check-stock test $(ARGS)

# Both browser modes that CI runs, one after the other. Not part of check.
e2e:
	@./tests/container/e2e
	@./tests/container/e2e --grouped

# The release files of the committed HEAD, written to the empty directory OUT.
pack:
	@node scripts/pack.ts $(if $(OUT),"$(OUT)")
