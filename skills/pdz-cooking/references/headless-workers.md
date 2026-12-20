# Headless workers

A host without subagents, or a small-context model behind a command-line runner such as `opencode run`, cannot use a Task or subagent tool. Run the worker as its own process, keep its output in a file of its own, and check the process table before trusting its state.

## What a small-context worker needs

- Lines, not whole files: search with `rg -n <pattern> <path>` (or `Select-String` on Windows) and read only the matching range.
- No dependency or build folders: never read `.venv`, `node_modules`, `dist` or `build`; one listing can hold hundreds of files and fills the context before any code is written.
- Code early: read the brief and the files it names, then make the first edit within the first few tool calls. A worker that surveys the whole repo first stalls.
- Slices, not a monolith: split a task that spans a migration, backend and frontend into slices before dispatch. Each slice gets its own brief and file list; slices that change one file run one after the other.
- Exact commands: name the test command and the files the worker may change, so it does not search for them.

## Start a worker detached

One log file per worker, named after the task. Parallel workers never write the same log file: their output interleaves and the final status line cannot be read. Check the runner's help for the option that sets its working folder.

```sh
# bash, including Git Bash on Windows
cd "<worktree>"
nohup opencode run "<brief>" > "worker-<task>.log" 2>&1 &
echo $! > "worker-<task>.pid"
```

```powershell
# PowerShell
Start-Process opencode -ArgumentList @("run", "<brief>") -WorkingDirectory "<worktree>" `
  -RedirectStandardOutput "worker-<task>.log" -RedirectStandardError "worker-<task>.err" `
  -WindowStyle Hidden -PassThru |
  Select-Object -ExpandProperty Id | Set-Content "worker-<task>.pid"
```

A runner may write progress to the error file. Read both files when checking it.

## Check liveness by the process command line

A stored process id is not proof that the worker is alive: the system reuses ids, and a wrapper shell can exit while the worker keeps running. Ask the process table for the command line and match both the runner and this worker's worktree.

```powershell
Get-CimInstance Win32_Process -Filter "ProcessId=<pid>" | Select-Object -ExpandProperty CommandLine
```

```sh
ps -p <pid> -o args=
```

When no line comes back, or it does not name this worker's worktree, the worker has stopped. Read the end of its log for the final `Status:` line and report that. A live process with a log that has not grown for several minutes is worth reporting to the owner; do not kill it and start another copy.

## Poll while it runs

- Read the end of the log every 10 to 15 seconds (`tail -n 20`, or `Get-Content -Tail 20`), never one foreground call that waits for the whole run.
- A growing log means the worker is working: keep waiting.
- When the process has exited, read the whole log's final status and report it on the lead's cadence.
- A failed worker gets its log and a changed brief, never the same brief sent twice.

## Detached push

A pre-push hook can run a large suite for many minutes. Pushing in the foreground looks like a hang and ends in a worker timeout. Start the push detached, with its own log file, and poll that log.

```sh
# bash, including Git Bash on Windows
git push -u origin HEAD > "push-<task>.log" 2>&1 &
echo $! > "push-<task>.pid"
```

```powershell
# PowerShell; git writes its progress and hook output to the error stream
Start-Process git -ArgumentList @("push", "-u", "origin", "HEAD") -WorkingDirectory "<worktree>" `
  -RedirectStandardError "push-<task>.log" -RedirectStandardOutput "push-<task>.out" `
  -WindowStyle Hidden -PassThru |
  Select-Object -ExpandProperty Id | Set-Content "push-<task>.pid"
```

- Poll every 10 to 15 seconds: read the last lines of the log and check the process command line as above.
- A growing log means the hook is still running. Keep waiting; never start a second push of the same branch.
- The push is done only when the process has exited and the log shows the branch was pushed.
- A non-zero exit or hook failure is reported with the log. Never hide it or mark a test skipped to get past it.
- Pushes wait in the lead's push queue, one push per machine at a time. Hand over the ready branch and wait; never retry a push on your own.
