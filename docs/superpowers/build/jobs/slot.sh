#!/bin/bash
# Run a browser or Blender command in one of two shared slots, so the machine is never overloaded: slot.sh <command...>
W=@WORK@
while :; do
  for n in 1 2; do
    exec 9>"$W/slot.$n"
    if flock -n 9; then "$@"; exit $?; fi
  done
  sleep 2
done
