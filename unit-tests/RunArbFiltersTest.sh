#!/bin/sh
# ArbFilters.kt 순수 Kotlin 단위 테스트 (오프라인 툴체인: kotlin-compiler-embeddable + JDK17)
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TC="$ROOT/toolchain"
JAVA="$TC/jdk-17.0.12+7/bin/java"
GLIB="$(ls -d "$TC"/gradle-home/wrapper/dists/gradle-8.7-bin/*/gradle-8.7/lib | head -1)"
KOTLINC_JAR="$GLIB/kotlin-compiler-embeddable-1.9.22.jar"
STDLIB_JAR="$GLIB/kotlin-stdlib-1.9.22.jar"
COMPILER_CP="$KOTLINC_JAR:$STDLIB_JAR:$GLIB/kotlin-reflect-1.9.22.jar:$GLIB/kotlin-script-runtime-1.9.22.jar:$GLIB/kotlin-daemon-embeddable-1.9.22.jar:$GLIB/trove4j-1.0.20200330.jar:$GLIB/annotations-24.0.1.jar"
OUT_DIR="$ROOT/arb-app/unit-tests/build"
rm -rf "$OUT_DIR"; mkdir -p "$OUT_DIR"
"$JAVA" -cp "$COMPILER_CP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  "$ROOT/arb-app/app/src/main/java/com/doublejoob/arbapp/ArbFilters.kt" \
  "$ROOT/arb-app/unit-tests/ArbFiltersTest.kt" \
  -classpath "$STDLIB_JAR" -d "$OUT_DIR/out.jar" -no-reflect 2>&1 | grep -v '^warning:' || true
"$JAVA" -cp "$OUT_DIR/out.jar:$STDLIB_JAR" ArbFiltersTest "$@"
