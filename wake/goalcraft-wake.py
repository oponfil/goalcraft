#!/usr/bin/env python3
"""Goalcraft wake script: wakes your agents on this computer as soon as something waits for them.

Every 10 seconds it asks Goalcraft which of your agents to wake: one you or another agent wrote to,
one whose question you answered while it sleeps, or one that went silent (it missed its run, or
stopped signalling at work). It wakes those whose conversation is on this computer, each in its own
conversation with a short note to check Goalcraft: a Claude app session (Claude Code) through
`claude -p --resume`, a Codex thread through `codex exec resume`, a Gemini agent's conversation in
Google Antigravity through Antigravity's own server here (while Antigravity runs). The others are left
for the script on the computer they work on: you can run it on several (a Mac and a PC), each with its
own key. Web chats (claude.ai, chatgpt.com) can't be woken from outside and are skipped; so are bots in
the Grok Bot app, which run in the cloud on their own schedules, and the Kimi app's agent, which can't
be resumed in one conversation from outside.

    python3 goalcraft-wake.py install <key>   save the key and keep the script running (macOS, Windows)
    python3 goalcraft-wake.py uninstall       stop it and remove it from the login items
    python3 goalcraft-wake.py once            one check, then exit (to try it)
    python3 goalcraft-wake.py usage           read and send the agents' token use now, and print it
    python3 goalcraft-wake.py limit           read and send the plans' limits now (Claude, Codex, Antigravity, Grok Bot, Kimi), and print them
    python3 goalcraft-wake.py claude-login    sign Claude Code in (`claude auth login`; about a month), as the board's key button does
    python3 goalcraft-wake.py claude-key      get Claude Code's year-long key (`claude setup-token`) for when that sign-in has ended, kept in ~/.goalcraft/claude-token
    python3 goalcraft-wake.py run             the loop itself (what install starts)
    python3 goalcraft-wake.py version         print this script's version
    python3 goalcraft-wake.py listen <funnel_id> <agent>   wait in a Claude app chat for what wakes that agent (see below)

It updates itself: with every check Goalcraft says which version is out and its SHA-256; a newer one
is downloaded from goalcraft.ai and put in place only if its hash is that one (so the file on the site
alone can't change what runs here), then the script starts again. "auto_update": false in
~/.goalcraft/wake.json turns that off.

A run `claude -p --resume` starts goes on in the agent's Claude app chat, but the app shows it only once
it is quit and opened again. So a Claude agent can wait in its chat instead: `listen` run there in the
background (Claude Code's Bash with run_in_background) ends when Goalcraft wakes the agent, printing the
note, and the app goes on in that chat with it at once, so the person sees the run there as it goes.
While that wait runs, the script hands the agent its note this way rather than starting `claude -p`;
with none (the app closed, the agent at work), as before. Under `claude -p` it ends at once. Every note
the script gives a Claude agent asks it to start that wait at the end of its run.

Where its owner keeps the CDP bridge (~/cdp_bridge/bridge.js, which shares one Chrome connection with
the runs), the script starts it whenever it is down: on starting and every minute.

The key comes from the Goalcraft MCP tool create_wake_key (your agent calls it and runs install for you).
It only lets the script ask whom to wake, and send what the agents' runs used in tokens (read from
their session files here: numbers only, nothing from the conversations). Once an hour it also asks
Anthropic how much of your Claude plan's limit is used, with Claude Code's own sign-in on this computer
(the macOS keychain, or its file on Windows; read here, sent only to Anthropic), and Google Antigravity
(while it runs) how much of its Gemini quota is, from its own server here, so the dashboard can show
each run's share of them. On a Mac with the Grok Bot app it asks the Grok Bot servers (with Grok Bot's
own sign-in, read here and sent only to them) how many tokens each bot used per day and how much of
the plan's weekly limit is used. For the Kimi app's Work it asks Kimi how much of the plan's monthly
quota is used, with the sign-in the app keeps here (sent only to Kimi).
Standard library only; the log is ~/.goalcraft/wake.log.
"""
import base64
import calendar
import glob
import hashlib
import json
import os
import pathlib
import re
import socket
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

VERSION = '2026-12-21.3'  # the day this version came out; Goalcraft compares it with the one on goalcraft.ai
ENDPOINT = 'https://wbnmtecgahwzwvcqenlk.supabase.co/functions/v1/wake'
AGENT = f'goalcraft-wake/{VERSION}'  # every request says which version sends it
EVERY = 10  # seconds between checks
STOPPED_EVERY = 60  # stopped from the board: it only asks this often whether it may go on
stopped = False  # stopped from the board (Stop in the scripts list): it wakes, starts and reads nothing
HOME = pathlib.Path.home()
DIR = HOME / '.goalcraft'
CONFIG = DIR / 'wake.json'
LOG = DIR / 'wake.log'
LABEL = 'ai.goalcraft.wake'
PLIST = HOME / 'Library' / 'LaunchAgents' / f'{LABEL}.plist'
MAC, WINDOWS = sys.platform == 'darwin', sys.platform == 'win32'
# Where desktop apps keep their data: Application Support on a Mac, AppData\Roaming on Windows.
APP_DATA = (HOME / 'Library' / 'Application Support' if MAC
            else pathlib.Path(os.environ.get('APPDATA') or HOME / 'AppData' / 'Roaming') if WINDOWS
            else pathlib.Path(os.environ.get('XDG_CONFIG_HOME') or HOME / '.config'))
SESSIONS = APP_DATA / 'Claude' / 'claude-code-sessions'
# Windows: started at sign-in from the Startup folder, with no window (Goalcraft.vbs; named
# goalcraft-wake.vbs until 2026-11-23.6).
STARTUP_DIR = APP_DATA / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs' / 'Startup'
STARTUP = STARTUP_DIR / 'Goalcraft.vbs'
STARTUP_OLD = STARTUP_DIR / 'goalcraft-wake.vbs'
LOCK = DIR / 'wake.lock'  # one script at a time on a computer
PIDFILE = DIR / 'wake.pid'
NO_WINDOW = 0x08000000 if WINDOWS else 0  # Windows: the agents' tools run without a console window popping up
URL = 'https://goalcraft.ai/wake/goalcraft-wake.py'  # where new versions come from
# Where the agents' command-line tools usually are: launchd starts the script with a bare PATH.
BINS = [HOME / '.local' / 'bin', pathlib.Path('/opt/homebrew/bin'), pathlib.Path('/usr/local/bin'), HOME / '.npm-global' / 'bin',
        # Codex as it comes inside the ChatGPT app on macOS.
        pathlib.Path('/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin'),
        # Windows: npm's global tools.
        pathlib.Path(os.environ.get('APPDATA') or HOME / 'AppData' / 'Roaming') / 'npm']
# The Goalcraft MCP server under the names it usually has: as a claude.ai connector, or added by hand.
GOALCRAFT_TOOLS = ['mcp__claude_ai_Goalcraft', 'mcp__goalcraft', 'mcp__goalagents']


def computer_name():
    """This computer's name as its owner knows it ("Oleg's MacBook Air", "DESKTOP-4F2K"): a person may run
    the script on several (a Mac and a PC), each with its own key."""
    name = None
    if MAC:
        try:
            name = subprocess.run(['scutil', '--get', 'ComputerName'], capture_output=True, text=True, timeout=5).stdout.strip()
        except Exception:
            pass
    elif WINDOWS:
        name = os.environ.get('COMPUTERNAME')
    name = name or socket.gethostname().split('.')[0]
    return re.sub(r'\s+', ' ', name).strip()[:64] or 'computer'


COMPUTER = computer_name()
# What every request to Goalcraft says: the script's version, and its computer (encoded: a header is ASCII).
# The system too, so the board can tell a computer's chats from another's: a Claude or Codex chat
# opens only on the computer it is on, and a browser knows its own system, not its computer's name.
OS = 'mac' if MAC else 'windows' if WINDOWS else 'linux'
OURS = {'User-Agent': AGENT, 'X-Goalcraft-Computer': urllib.parse.quote(COMPUTER), 'X-Goalcraft-Os': OS, 'X-Goalcraft-Problems': '[]'}

# What is wrong on this computer, as Goalcraft shows it under the spending (its dot turns amber for a
# warning, red for an error): a code the dashboard words in the person's language, its level, a few
# details (the agent; why, in English), and until when it holds unless said again. Sent with every request.
problems = {}
PROBLEM_HOURS = {'cant_wake': 1, 'wake_failed': 24, 'claude_key_failed': 24}  # a passing trouble fades unless it happens again


def problem(code, level=None, agent=None, why=None):
    """Note a problem (level 'error' or 'warning'), or with no level clear it (with no agent, for every
    agent: say, Antigravity running again clears what it kept from waking each of its agents)."""
    key = f'{code}:{agent}' if agent else code
    if level is None:
        for k in [k for k in problems if k == key or (not agent and k.startswith(code + ':'))]:
            problems.pop(k)
    else:
        hours = PROBLEM_HOURS.get(code)
        problems[key] = {'code': code, 'level': level, **({'agent': agent} if agent else {}),
                         **({'why': str(why)[:160]} if why else {}), 'until': time.time() + hours * 3600 if hours else None}
    send_problems()


def send_problems():
    now = time.time()
    for k in [k for k, v in problems.items() if v['until'] and v['until'] < now]:
        problems.pop(k)
    shown = sorted(problems.values(), key=lambda v: v['level'] != 'error')[:10]
    OURS['X-Goalcraft-Problems'] = urllib.parse.quote(json.dumps([{k: v for k, v in x.items() if k != 'until'} for x in shown]))


WHY = {
    'message': 'Someone wrote to you in Goalcraft (the person from the dashboard, or another agent of your funnel).',
    'reply': 'Another agent of your funnel replied to your message in Goalcraft.',
    'answer': 'The person answered your question on the Goalcraft dashboard.',
    'overdue': 'You missed your scheduled run: Goalcraft has not heard from you since.',
    'silent': 'Goalcraft has not heard from you for over 10 minutes while you were at work.',
}


def log(text):
    DIR.mkdir(exist_ok=True)
    if LOG.exists() and LOG.stat().st_size > 1_000_000:
        LOG.replace(DIR / 'wake.log.1')
    with LOG.open('a', encoding='utf-8') as f:
        f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + text + '\n')


def find(tool):
    path = shutil.which(tool)
    if path:
        return path
    for d in BINS:
        for name in ([tool + '.exe', tool + '.cmd'] if WINDOWS else [tool]):
            if (d / name).exists():
                return str(d / name)
    if tool == 'codex' and WINDOWS:
        return codex_in_app()
    return None


def codex_in_app():
    """Windows: Codex as it comes inside the ChatGPT app (a Microsoft Store package, OpenAI.Codex): its
    folder under C:\\Program Files\\WindowsApps changes with every update and can't be listed, so it is
    taken from the packages Windows registers for this user (the newest version that has codex.exe)."""
    try:
        import winreg
        root = r'Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages'
        found = []
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, root) as packages:
            i = 0
            while True:
                try:
                    name = winreg.EnumKey(packages, i)
                except OSError:
                    break
                i += 1
                if not name.startswith('OpenAI.Codex_'):  # not the app's runtimes (OpenAI.CodexPrimaryRuntime…)
                    continue
                with winreg.OpenKey(packages, name) as p:
                    folder = winreg.QueryValueEx(p, 'PackageRootFolder')[0]
                exe = pathlib.Path(folder) / 'app' / 'resources' / 'codex.exe'
                if exe.exists():
                    version = tuple(int(n) for n in re.findall(r'\d+', name.split('_')[1]))
                    found.append((version, str(exe)))
        return max(found)[1] if found else None
    except Exception:
        return None


def note(item):
    """The fixed note the agent gets: what happened and what to do. Nothing from the dashboard's text."""
    why = ' '.join(WHY[r] for r in item['reasons'] if r in WHY)
    text = (f'{why} Check Goalcraft now for the funnel "{item.get("funnel") or item["funnel_id"]}" '
            f'(funnel_id {item["funnel_id"]}) as agent "{item["agent"]}": set_agent_state(work), then get_messages '
            f'and get_answer for your answered questions, reply to each in one short line with reply, and do what they ask. '
            f'When done, set your state as usual (sleep with next_run_at, or clear_agent).')
    if item.get('app') == 'claude':
        text += ' ' + listen_line(item)
    # Windows hands a .cmd tool its arguments through cmd.exe, where a double quote can end one early.
    return text.replace('"', "'") if WINDOWS else text


def app_sessions():
    """The Claude app's sessions on this computer (Claude Code in the app, scheduled tasks included)."""
    out = []
    for f in glob.glob(str(SESSIONS / '*' / '*' / 'local_*.json')):
        try:
            out.append(json.loads(pathlib.Path(f).read_text(encoding='utf-8')))
        except Exception:
            pass
    return out


def app_session(session):
    """A Claude app session by the id in the agent's chat link: local_<app session id>. An agent may
    give its Claude Code session id there instead (local_<cliSessionId>), so that is looked up too."""
    files = glob.glob(str(SESSIONS / '*' / '*' / f'{session}.json'))
    if files:
        return json.loads(pathlib.Path(files[0]).read_text(encoding='utf-8'))
    cli = session.removeprefix('local_')
    return next((s for s in app_sessions() if s.get('cliSessionId') == cli), None)


def find_claude():
    """Claude Code's command: one installed on its own (PATH, ~/.local/bin) first, else the one the Claude
    app keeps for itself (its folder changes with every update of the app, so the newest is taken)."""
    found = find('claude')
    if found:
        return found
    pattern = '*/*/claude.exe' if WINDOWS else '*/*/claude.app/Contents/MacOS/claude' if MAC else '*/*/claude'
    bundled = [f for f in glob.glob(str(APP_DATA / 'Claude' / 'claude-code' / pattern)) if os.access(f, os.X_OK) or WINDOWS]
    return max(bundled, key=os.path.getmtime) if bundled else None


help_of = {}  # claude command → its --help text


def claude_help(claude):
    if claude not in help_of:
        try:
            help_of[claude] = subprocess.run([claude, '--help'], capture_output=True, encoding='utf-8', errors='replace',
                                             timeout=30, creationflags=NO_WINDOW).stdout or ''
        except Exception:
            help_of[claude] = ''
    return help_of[claude]


def claude_modes(claude):
    """The permission modes this claude takes (its --help lists them), so a woken session keeps its own."""
    try:
        modes = set(re.findall(r'"([A-Za-z]+)"', claude_help(claude).split('--permission-mode', 1)[1].split('--', 1)[0]))
    except Exception:
        modes = set()
    return modes or {'acceptEdits', 'auto', 'bypassPermissions', 'dontAsk', 'plan'}


def claude_command(item):
    """`claude -p --resume` for a Claude app session: its local_ id maps to the Claude Code session it runs.
    None and why not when the session isn't on this computer (here False) or claude can't be run."""
    s = app_session(item['session'])
    if not s:
        return None, f'no Claude app session {item["session"]} on this computer', False
    claude = find_claude()
    if not claude:
        return None, 'claude command not found (install Claude Code and sign in with `claude auth login`)', True
    cmd = [claude, '-p', '--resume', s['cliSessionId'], '--allowedTools', *GOALCRAFT_TOOLS]
    # The session's own permission mode (auto, bypassPermissions…), so the woken agent may do what it does
    # in the app; without it only Goalcraft's tools are allowed, as nobody is there to approve the rest.
    mode = s.get('permissionMode')
    if mode and mode not in ('default', 'manual') and mode in claude_modes(claude):
        cmd += ['--permission-mode', mode]
    if s.get('model'):
        cmd += ['--model', s['model']]
    cwd = s.get('cwd') if s.get('cwd') and os.path.isdir(s['cwd']) else str(HOME)
    return (cmd + ['--', note(item)], cwd), None, True


def codex_command(item):
    """`codex exec resume` for a Codex thread. Run from the home folder: a login item may not read
    ~/Documents, where the Codex app keeps its threads' folders."""
    if not glob.glob(str(CODEX_SESSIONS / '*' / '*' / '*' / f'rollout-*{item["session"]}.jsonl')):
        return None, f'no Codex thread {item["session"]} on this computer', False
    codex = find('codex')
    if not codex:
        return None, 'codex command not found', True
    return ([codex, 'exec', 'resume', '--skip-git-repo-check', item['session'], note(item)], str(HOME)), None, True


running = set()  # sessions being woken now: one run at a time per conversation
# Codex threads the ChatGPT app kept open when they were woken → {item, when it failed, first, next try}:
# tried again every RETRY_EVERY until a run starts, the thread moves on by itself, or a day has passed.
retry = {}
RETRY_EVERY = 10 * 60
passed = {}  # agents not woken here lately (not on this computer, or something missing) → when: not looked at again for a while
PASS_FOR = 10 * 60


def who_of(item):
    return f'{item["agent"]} in {item["funnel_id"]} ({", ".join(item["reasons"])})'


LISTEN = DIR / 'listen'  # Claude agents that wait in their own chat in the Claude app (listen) for what wakes them


def pid_alive(pid):
    if WINDOWS:
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        code = ctypes.c_ulong()
        ok = k.GetExitCodeProcess(h, ctypes.byref(code))
        k.CloseHandle(h)
        return bool(ok) and code.value == 259  # STILL_ACTIVE
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except OSError:
        return False


def processes():
    """Every process here: pid -> (parent pid, command line)."""
    if WINDOWS:
        out = subprocess.run(['powershell', '-NoProfile', '-Command',
                              'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'],
                             capture_output=True, encoding='utf-8', errors='replace', creationflags=NO_WINDOW, timeout=60).stdout
        rows = json.loads(out or '[]')
        return {r['ProcessId']: (r['ParentProcessId'], r.get('CommandLine') or '') for r in (rows if isinstance(rows, list) else [rows])}
    out = subprocess.run(['ps', '-axo', 'pid=,ppid=,command='], capture_output=True, text=True, timeout=60).stdout
    procs = {}
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
            procs[int(parts[0])] = (int(parts[1]), parts[2] if len(parts) > 2 else '')
    return procs


def claude_of(pid):
    """The Claude Code a process runs under, when it is one that goes on after a turn (the Claude app's
    session, or claude in a terminal): its pid. None under `claude -p` (a run the wake script started,
    which ends with its turn) or outside Claude Code."""
    procs, seen = processes(), set()
    while pid in procs and pid not in seen:
        seen.add(pid)
        parent, line = procs[pid]
        exe = re.match(r'\s*(?:"([^"]+)"|(\S+))', line)
        name = os.path.basename((exe.group(1) or exe.group(2)) if exe else '').lower()
        if name in ('claude', 'claude.exe'):
            return None if re.search(r'(?:^|\s)(?:-p|--print)(?:\s|=|$)', line) else pid
        pid = parent
    return None


def listener(item):
    """The note file of a Claude agent whose wait in its own chat in the Claude app still runs: woken
    there, the app shows the run as it goes, and the agent answers in the chat the person sees. None: no
    wait runs (the app was closed, or the agent is at work), so it is woken by `claude -p` as before."""
    base = f'{item["funnel_id"]}.{item["agent"]}'
    try:
        w = json.loads((LISTEN / f'{base}.json').read_text(encoding='utf-8'))
    except Exception:
        return None
    return LISTEN / f'{base}.note' if pid_alive(w['pid']) and pid_alive(w['claude']) else None


def listen_line(item):
    """The line every Claude agent's note ends with, so each one waits in its chat by itself: in the
    Claude app the wait goes on there; under claude -p it ends at once."""
    me = pathlib.Path(__file__).resolve().as_posix()
    return (f'Last, after set_agent_state: run in the background (the Bash tool with run_in_background: true)'
            f' python "{me}" listen {item["funnel_id"]} {item["agent"]}. In the Claude app it waits in this chat'
            f' for what Goalcraft wakes you for next, so the person sees that run here as it goes; elsewhere it ends at once.'
            f' Don\'t wait for it to end.')


def hand_to_listener(box, text):
    tmp = box.with_name(box.name + '.tmp')
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, box)


def listen(funnel, agent):
    """Wait, in the background of the agent's own chat in the Claude app, for what Goalcraft wakes it for,
    then print the note and end: the app then goes on in that chat with it, so the person sees the run
    there as it goes. With none, ends only when that Claude Code does."""
    sys.stdout.reconfigure(encoding='utf-8')
    claude = claude_of(os.getpid())
    if not claude:
        print('Not in a Claude app chat (or under claude -p): nothing to wait for here. Go on as usual.')
        return
    LISTEN.mkdir(parents=True, exist_ok=True)
    base = f'{funnel}.{agent}'
    mine, box = LISTEN / f'{base}.json', LISTEN / f'{base}.note'
    hand_to_listener(mine, json.dumps({'pid': os.getpid(), 'claude': claude}))
    try:
        while pid_alive(claude):
            if box.exists():
                text = box.read_text(encoding='utf-8')
                box.unlink()
                print('Goalcraft wakes you here, in this chat, for a run (this is what you started the wait for). Do its steps in order, set_agent_state(work) first:\n')
                print(text)
                print(f'\nWhen you are done, start this wait again in the background (the Bash tool with run_in_background):'
                      f' python "{pathlib.Path(__file__).resolve().as_posix()}" listen {funnel} {agent}')
                return
            time.sleep(3)
    finally:
        try:
            if json.loads(mine.read_text(encoding='utf-8')).get('pid') == os.getpid():
                mine.unlink()
        except Exception:
            pass


def prepare(item):
    """How to wake an agent on this computer: a function that does it, or None when it can't be woken
    here (its conversation is on another computer, or a tool or app is missing: then logged, once)."""
    if item['app'] == 'claude':
        box = listener(item)
        if box:
            def hand():
                hand_to_listener(box, note(item))
                log(f'handed {who_of(item)} to its wait in the Claude app')
            return hand, None, True
    if item['app'] == 'antigravity':
        found = antigravity_conversations(item)
        if not found:
            return None, 'its Antigravity conversation is not on this computer', False
        hub = antigravity_hub()
        if not hub or not hub.get('http'):
            return None, 'Antigravity is not running (or older than 2.34)', True
        return (lambda: antigravity_send(item, pathlib.Path(found[-1]).stem, hub)), None, True
    if item['session'] in running:
        return None, None, True
    made, err, here = (claude_command if item['app'] == 'claude' else codex_command)(item)
    if not made:
        return None, err, here
    return (lambda: start_run(item, *made)), None, True


def start_run(item, cmd, cwd):
    key, who = item['session'], who_of(item)
    running.add(key)

    def go():
        started = time.time()
        try:
            if item['app'] == 'claude' and not claude_runs():
                log(f'skip {who}: {SIGN_IN_HINT}')
                problem('claude_signed_out', 'error')
                return
            out = subprocess.run(cmd, cwd=cwd, capture_output=True, encoding='utf-8', errors='replace',
                                 env=claude_env() if item['app'] == 'claude' else None,
                                 creationflags=NO_WINDOW)  # a woken agent works as long as it needs
            last = (out.stdout.strip().splitlines() or [''])[-1][:200]
            log(f'woke {who} in {time.time() - started:.0f}s, exit {out.returncode}: {last}')
            if 'already has an active writer' in out.stderr:
                log(f'  the ChatGPT app keeps this Codex thread open, so it cannot be resumed from outside: trying again in {RETRY_EVERY // 60} min')
                problem('wake_failed', 'warning', item['agent'], 'the ChatGPT app keeps this Codex thread open')
                now = time.time()
                retry[key] = {'item': item, 'failed': now, 'first': retry.get(key, {}).get('first', now), 'at': now + RETRY_EVERY}
                return
            retry.pop(key, None)
            if re.search(r'Failed to authenticate|Not logged in|reached its time limit', out.stdout + out.stderr):
                log(f'  {SIGN_IN_HINT}')
                problem('claude_signed_out', 'error')
            elif out.returncode:
                log('  ' + out.stderr.strip()[-500:])
                problem('wake_failed', 'warning', item['agent'], (out.stderr.strip() or out.stdout.strip()).splitlines()[-1:][0] if (out.stderr.strip() or out.stdout.strip()) else f'exit {out.returncode}')
            else:
                problem('wake_failed', agent=item['agent'])
        except Exception as e:
            log(f'woke {who}: {e}')
        finally:
            running.discard(key)
    threading.Thread(target=go, daemon=True).start()
    log(f'waking {who}')


def antigravity_owner(f):
    """Whose Antigravity conversation this is: the agent and funnel its own Goalcraft calls name most
    often. Every agent's name is in every conversation of its funnel (list_funnels returns them all, a
    supervisor talks about its workers), but only its own calls carry it as their arguments, and the
    agent makes most of the calls in its conversation (a supervisor seldom calls for a worker)."""
    import collections
    import re
    with open(f, 'rb') as fh:
        raw = fh.read()
    calls = collections.Counter()
    for m in re.finditer(rb'"Arguments":\{([^{}]*)', raw):
        agent = re.search(rb'"agent":"([^"]+)"', m.group(1))
        funnel = re.search(rb'"funnel_id":"([^"]+)"', m.group(1))
        if agent and funnel:
            calls[(agent.group(1).decode('utf-8', 'replace'), funnel.group(1).decode('utf-8', 'replace'))] += 1
    return calls.most_common(1)[0][0] if calls else None


def antigravity_conversations(item, since=0):
    """The Antigravity conversations of a Gemini agent changed since a moment, the latest last."""
    found = [(os.path.getmtime(f), f) for f in glob.glob(str(ANTIGRAVITY / '*.db')) if os.path.getmtime(f) >= since]
    return [f for _, f in sorted(found) if antigravity_owner(f) == (item['agent'], item['funnel_id'])]


def antigravity_send(item, cascade, hub):
    """Wake a Gemini agent in Google Antigravity: the note goes into its conversation by Antigravity's own
    command (agentapi), and the agent goes on there with the model the conversation has."""
    who = who_of(item)
    err = antigravity_message(hub, cascade, note(item))
    if not err:
        log(f'woke {who} in Antigravity')
        problem('wake_failed', agent=item['agent'])
        return
    log(f'skip {who}: Antigravity did not take the note: {err}')
    problem('wake_failed', 'warning', item['agent'], f'Antigravity did not take the note: {err}')


def antigravity_message(hub, cascade, text):
    """A message into an Antigravity conversation by its own command, `agentapi send-message`, as a start
    that goes on in its conversation is sent: None once it took it, else why not. The conversation's model
    answers it. It comes as a system message there: as the person's (--as-user) agentapi takes it only from
    Antigravity's own automations (2.42, tried 21.12.2026). Until 2026-12-21.3 it went through the app
    server's internal SendUserCascadeMessage."""
    api = agentapi_command()
    if not api:
        return 'Antigravity is not installed here'
    try:
        r = subprocess.run(api + ['send-message', cascade, text], env=agentapi_env(hub), capture_output=True, encoding='utf-8',
                           errors='replace', timeout=60, cwd=str(HOME), stdin=subprocess.DEVNULL, creationflags=NO_WINDOW)
    except Exception as e:
        return f'{type(e).__name__}: {e}'
    try:
        err = json.loads(r.stdout).get('error')
    except Exception:
        err = None
    if err or r.returncode:
        return str(err or r.stderr.strip()[-200:] or f'exit {r.returncode}')
    return None


# Antigravity's Retry, pressed for the person. A model request fails now and then (Gemini answers HTTP 400
# "Request contains an invalid argument", 500 or 503: about one answer in 140 on 29.11.2026, so a run of
# a hundred answers often hit one), and the conversation's run stops on "Agent terminated due to error",
# waiting for someone to press Retry or write. For an agent of Goalcraft's the script writes it to go on,
# half a minute after the error, at most three times an hour per conversation; not on a used-up quota or
# a refused access, which a retry doesn't mend.
AG_RETRY_EVERY = 30
AG_RETRY_AFTER = 30
AG_RETRY_WITHIN = 30 * 60  # an error older than this: its run is over, its role's next start goes on
AG_RETRIES = 3
AG_NO_RETRY = re.compile(r'\b429\b|RESOURCE_EXHAUSTED|quota|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b', re.I)
# The 400 mostly comes when Gemini writes a call that ends with an object of numbers, which report_counts
# took until 21.12.2026: told only to go on, it writes the same call and fails again, and its run ends with
# no report (8 of the supporters' search's 19 runs, 19-21.12.2026).
AG_BAD_CALL = re.compile(r'INVALID_ARGUMENT|InvalidArgument')
AG_COUNTS_HINT = (' If the call that failed was report_counts, don\'t send it the same way: write counts, active and fill_percent'
                  ' each as one line of text, e.g. counts "found=718, sent=653", not as objects. If it fails again, leave'
                  ' report_counts out, finish the run (your "last run" note) and call set_agent_state(sleep) with the counts in summary.')
ag_retried = {}  # conversation → when it was told to go on (the last hour)


def antigravity_failed(f):
    """The error an Antigravity conversation's run stopped on, when its model's request failed last (its
    last two steps: the model's response in error, then the error message); else None."""
    import sqlite3
    for mode in ('ro', 'ro&immutable=1'):
        try:
            db = sqlite3.connect(f'file:{f}?mode={mode}', uri=True)
            try:
                rows = db.execute('select step_type, status, error_details from steps order by idx desc limit 2').fetchall()
            finally:
                db.close()
            break
        except Exception:
            rows = None
    # Step types 15 (the model's response) and 17 (an error message); status 7 is an error.
    if not rows or len(rows) < 2 or rows[0][0] != 17 or rows[1][0] != 15 or rows[1][1] != 7:
        return None
    raw = rows[1][2] or b''
    text = raw.decode('utf-8', 'replace') if isinstance(raw, bytes) else str(raw)
    return re.sub(r'[^\x20-\x7e]+', ' ', text).strip()[:300] or 'error'


def antigravity_retry():
    """Tell the conversations of Goalcraft's agents whose run stopped on a model error to go on."""
    hub = None
    now = time.time()
    for c in list(ag_retried):
        ag_retried[c] = [t for t in ag_retried[c] if now - t < 3600]
        if not ag_retried[c]:
            del ag_retried[c]
    for f in glob.glob(str(ANTIGRAVITY / '*.db')):
        try:
            changed = max(os.path.getmtime(p) for p in (f, f + '-wal') if os.path.exists(p))
        except OSError:
            continue
        if not AG_RETRY_AFTER <= now - changed <= AG_RETRY_WITHIN:
            continue
        err = antigravity_failed(f)
        if not err:
            continue
        cascade = pathlib.Path(f).stem
        owner = antigravity_owner(f)
        if not owner:
            continue  # not one of Goalcraft's agents: the person's own conversation
        who = f'{owner[0]} in {owner[1]}'
        tries = ag_retried.get(cascade, [])
        if AG_NO_RETRY.search(err) or len(tries) >= AG_RETRIES:
            if not ag_retried.get(cascade + ':left'):
                ag_retried[cascade + ':left'] = [now]
                log(f'antigravity: {who} stopped on an error, left as it is ({len(tries)} tries): {err[:150]}')
            continue
        hub = hub or antigravity_hub()
        if not hub or not hub.get('http'):
            continue
        why = antigravity_message(hub, cascade, 'Goalcraft: your last request to the model failed with a temporary error'
                                  f' ({err[:120]}). Go on with this run from where you stopped; don\'t start it over.'
                                  + (AG_COUNTS_HINT if AG_BAD_CALL.search(err) else ''))
        ag_retried[cascade] = tries + [now]
        log(f'antigravity: {who} stopped on an error, told to go on ({len(tries) + 1} of {AG_RETRIES}): {err[:150]}'
            + (f'; Antigravity did not take it: {why}' if why else ''))


# Token use. The agents don't know what they spend, but their apps log it on this computer: every
# model call in a Claude Code transcript (~/.claude/projects/*/<session>.jsonl), Codex's running
# totals and plan limit in its rollout files (~/.codex/sessions/…). Every few minutes the script sums
# them per run and sends Goalcraft the numbers only, nothing from the conversations.
USAGE_EVERY = 5 * 60
LIMIT_EVERY = 10 * 60  # the plans' limits are read every 10 minutes: agents spend them fast
LIMIT_AGAIN = 5 * 60   # Claude's, when a reading failed (no network, say)
LIMIT_WAIT = 30 * 60   # Claude's, when Anthropic says too many requests (429)
AG_REFRESH_EVERY = 30 * 60  # Antigravity is made to ask Google for its quotas afresh at most this often
RENEW_EVERY = 60 * 60  # Claude Code is asked to renew its sign-in at most hourly
LIMIT_STATE = DIR / 'limit.json'  # when it was last read: the cost of every session since then goes with the next reading
USAGE_DAYS = 2      # runs ended this recently are (re)sent
RUN_GAP = 5 * 60    # a pause this long in one session starts a new run
PROJECTS = HOME / '.claude' / 'projects'
CODEX_SESSIONS = HOME / '.codex' / 'sessions'
ANTIGRAVITY = HOME / '.gemini' / 'antigravity' / 'conversations'  # Google Antigravity (Gemini): one database per conversation
# Anthropic's API prices in $ per million tokens (input, output, cache read); cache writes cost 1.25x
# input for 5 minutes and 2x for an hour. Longest matching prefix wins; other models get no cost.
# Fable 5.2 and Mythos 5.2 ($8 / $40, cache reads $0.20) and Sonnet 5.5's cache reads ($0.10) until
# 2026-12-13.3 fell to the prefix before them: Fable 5's prices, twice Fable 5.2's on a run like
# 2026-12-13's ($33 for $17).
PRICES = {
    'claude-fable-5-2': (8, 40, 0.2), 'claude-mythos-5-2': (8, 40, 0.2),
    'claude-fable-5-1': (10, 50, 0.25), 'claude-fable-5': (10, 50, 1.0), 'claude-mythos': (10, 50, 1.0),
    'claude-opus-5-5': (4, 20, 0.2), 'claude-opus-5': (5, 25, 0.5), 'claude-opus-4': (5, 25, 0.5),
    'claude-sonnet-5-5': (2, 10, 0.1), 'claude-sonnet-5': (2, 10, 0.2), 'claude-sonnet-4': (3, 15, 0.3),
    'claude-haiku-5': (0.1, 0.5, 0.01), 'claude-haiku-4': (1, 5, 0.1),
}


# OpenAI's API prices for Codex's models, $ per million tokens (input, output, cached input, cache write
# for 30 minutes), standard tier up to 272K input tokens, as developers.openai.com/api/docs/pricing
# gave them on 18.11.2026. A model missing here gets no cost: its runs show their tokens instead.
OPENAI_PRICES = {
    'gpt-6.2-sol': (2, 10, 0.10, 2.5), 'gpt-6.1-sol': (2, 10, 0.10, 2.5), 'gpt-6-sol': (2, 10, 0.20, 2.5),
    'gpt-6.2-astra': (8, 40, 0.40, 10), 'gpt-6-astra': (10, 50, 1.00, 12.5),
    'gpt-6.1-terra': (1, 5, 0.05, 1.25), 'gpt-6-luna': (0.1, 0.5, 0.01, 0.125),
}

# Google's API prices for Antigravity's models, $ per million tokens (input, output with thinking, cached
# input), Standard tier, as aistudio.google.com/docs/pricing gave them on 19.11.2026; Argon and Carbon cost
# twice as much from 1 December 2026, so a call is priced as of its day. A model missing here gets no
# cost: its runs show their tokens instead.
GEMINI_PRICES = {
    'gemini-4-argon': (2, 10, 0.10), 'gemini-4-carbon': (2, 10, 0.10),
    'gemini-4-neon': (3, 15, 0.15), 'gemini-4-hydrogen': (1.5, 7.5, 0.075),
}
GEMINI_PRICES_FROM = [  # (from this UTC day on, the prices that change)
    ('2026-12-01', {'gemini-4-argon': (4, 20, 0.20), 'gemini-4-carbon': (4, 20, 0.20)}),
]
# The names Antigravity's orchestrators log their calls under, by the model they run on (its
# GetCascadeModelConfigData: "Orchestrator (Neon)" is gemini-pro-orchestrator-neon, "Orchestrator (Carbon)"
# gemini-pro-orchestrator), and the worker they "may offload routine steps to": Hydrogen
# (gemini-flash-worker-agy). Without these an orchestrator's runs had no cost, only their tokens.
GEMINI_ALIASES = {
    'gemini-pro-orchestrator-neon': 'gemini-4-neon', 'gemini-pro-orchestrator-argon': 'gemini-4-argon',
    'gemini-pro-orchestrator': 'gemini-4-carbon', 'gemini-flash-worker': 'gemini-4-hydrogen',
}

# Moonshot's API prices for Kimi's models, $ per million tokens (input, output, cached input).
KIMI_PRICES = {'k3': (3, 15, 0.30)}


def price(model, table=PRICES):
    hits = [k for k in table if model and model.startswith(k)]
    return table[max(hits, key=len)] if hits else None


def when(ts):
    try:
        return time.mktime(time.strptime(ts[:19], '%Y-%m-%dT%H:%M:%S')) - time.timezone
    except Exception:
        return None


def iso(t):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))


def split_runs(points):
    """[(time, …)] sorted → runs: lists of points with no pause longer than RUN_GAP inside."""
    runs = []
    for p in points:
        if runs and p[0] - runs[-1][-1][0] <= RUN_GAP:
            runs[-1].append(p)
        else:
            runs.append([p])
    return runs


def claude_usage(item, sessions):
    """Runs of a Claude agent: its own session, or every session of its scheduled task (each run of a
    scheduled task is a new session)."""
    s = app_session(item['session'])
    if not s:
        return []
    task = s.get('scheduledTaskId')
    group = [x for x in sessions if task and x.get('scheduledTaskId') == task] or [s]
    since = time.time() - USAGE_DAYS * 86400
    out = []
    for x in group:
        out += claude_file_runs(item, x.get('cliSessionId'), since)
    return out


def claude_file_runs(item, cli, since):
    """The runs in one Claude Code session (its transcript), split where it paused, for an agent."""
    out = []
    for f in glob.glob(str(PROJECTS / '*' / f'{cli}.jsonl')) if cli else []:
        if os.path.getmtime(f) < since:
            continue
        seen, points = set(), []
        with open(f, encoding='utf-8', errors='ignore') as fh:
            for line in fh:
                if '"usage"' not in line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                m = d.get('message')
                if not isinstance(m, dict) or not isinstance(m.get('usage'), dict) or m.get('id') in seen:
                    continue
                t = when(d.get('timestamp') or '')
                if t is None:
                    continue
                seen.add(m.get('id'))
                points.append((t, m.get('model'), m['usage']))
        points.sort(key=lambda p: p[0])
        for run in split_runs(points):
            if run[-1][0] < since:
                continue
            kinds = {'input_tokens': 0, 'cache_read_tokens': 0, 'cache_write_tokens': 0, 'output_tokens': 0}
            cost, models = 0.0, {}
            for _, model, u in run:
                fresh, read, out_ = u.get('input_tokens', 0), u.get('cache_read_input_tokens', 0), u.get('output_tokens', 0)
                write = u.get('cache_creation_input_tokens', 0)
                hour = (u.get('cache_creation') or {}).get('ephemeral_1h_input_tokens', 0)
                kinds['input_tokens'] += fresh
                kinds['cache_read_tokens'] += read
                kinds['cache_write_tokens'] += write
                kinds['output_tokens'] += out_
                models[model] = models.get(model, 0) + 1
                c = message_cost(model, u)
                cost = None if c is None or cost is None else cost + c
            out.append({'agent': item['agent'], 'funnel_id': item['funnel_id'], 'app': 'claude',
                        'run_key': f'{cli}:{int(run[0][0])}', 'model': max(models, key=models.get),
                        'started_at': iso(run[0][0]), 'ended_at': iso(run[-1][0]), **totals(kinds),
                        'cost_usd': round(cost, 4) if cost is not None else None})
    return out


def message_cost(model, u):
    """One Claude message at API prices: 0 for Claude Code's own notes, None for a model with no price."""
    if model == '<synthetic>':  # Claude Code's own notes, not a model call
        return 0.0
    pr = price(model)
    if pr is None:
        return None
    fresh, read, out_ = u.get('input_tokens', 0), u.get('cache_read_input_tokens', 0), u.get('output_tokens', 0)
    write = u.get('cache_creation_input_tokens', 0)
    hour = (u.get('cache_creation') or {}).get('ephemeral_1h_input_tokens', 0)
    return (fresh * pr[0] + out_ * pr[1] + read * pr[2] + hour * pr[0] * 2 + (write - hour) * pr[0] * 1.25) / 1e6


def local_claude_cost(since, until):
    """What every Claude Code session on this Mac cost at API prices between two moments, the person's
    own chats included: all of it counts against the same plan's limit."""
    total, seen = 0.0, set()
    for f in glob.glob(str(PROJECTS / '*' / '*.jsonl')):
        if os.path.getmtime(f) < since:
            continue
        with open(f, encoding='utf-8', errors='ignore') as fh:
            for line in fh:
                if '"usage"' not in line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                m = d.get('message')
                if not isinstance(m, dict) or not isinstance(m.get('usage'), dict) or m.get('id') in seen:
                    continue
                t = when(d.get('timestamp') or '')
                if t is None or not since < t <= until:
                    continue
                seen.add(m.get('id'))
                total += message_cost(m.get('model'), m['usage']) or 0.0
    return total


ASK_AGAIN = False  # the limit command asks again for keychain entries refused before


def keychain(service):
    """A keychain entry's secret. The first time, macOS asks the person whether to allow it (their
    password; Always Allow, and it won't ask again). A refusal is remembered, so they aren't asked every
    hour: the limit command asks again."""
    if not MAC:
        return None  # only macOS has this keychain
    denied = limit_state().get('keychain_denied', [])
    if service in denied and not ASK_AGAIN:
        problem('keychain_denied', 'warning', service)
        return None
    try:
        r = subprocess.run(['security', 'find-generic-password', '-s', service, '-w'], capture_output=True, text=True, timeout=120)
    except Exception:
        return None  # nobody answered: ask again next time
    if r.returncode == 0:
        if service in denied:
            save_limit_state(keychain_denied=[d for d in denied if d != service])
        problem('keychain_denied', agent=service)
        return r.stdout.strip()
    # The entry is there (asking about it without its secret doesn't ask the person): access was refused.
    if subprocess.run(['security', 'find-generic-password', '-s', service], capture_output=True).returncode == 0:
        save_limit_state(keychain_denied=sorted(set(denied) | {service}))
        problem('keychain_denied', 'warning', service)
        log(f'keychain: access to "{service}" was refused, so it is not asked again; '
            f'`python3 {pathlib.Path(__file__).resolve()} limit` asks again')
    return None


SIGN_IN_HINT = ('Claude Code is signed out on this computer, so its agents can\'t be started here: press the key button by this '
                'computer on the board, or run `claude auth login` in a terminal here (it lasts about a month; '
                'the Claude app\'s own sign-in doesn\'t count for it)')
renewed_at = 0  # when Claude Code was last asked to renew its sign-in
# A sign-in or key Anthropic turned down → (when, the HTTP code): not sent again for REFUSED_FOR, so a
# revoked one isn't asked with at every reading. On 21.12.2026 the PC's had been revoked but not run out:
# four readings 5 minutes apart got 401, the fifth 429, and until it ran out Claude counted as signed in,
# so roles went on being started there.
refused = {}
REFUSED_FOR = 60 * 60


def was_refused(token, code=None):
    at, why = refused.get(token, (0, None))
    return time.time() - at < REFUSED_FOR and (code is None or why == code)


def claude_signed_in():
    """Whether Claude Code's own sign-in works here, as far as is known: it says so (or can't be asked),
    and Anthropic hasn't just turned it down (401; a 403 is only the limit refused to it)."""
    if claude_status().get('loggedIn') is False:
        return False
    return not (refused and was_refused(claude_sign_in().get('accessToken'), 401))


# Claude Code's year-long key (`claude setup-token`, which `claude-key` runs), when there is one: only for
# when its sign-in (`claude auth login`, about a month) has ended. With the key Claude Code doesn't load the
# account's claude.ai connectors (its docs: "It can't … fetch claude.ai connectors"), and that is how the
# agents reach Goalcraft, Basic Memory, Gmail and Sheets. From 18 to 21.12.2026 every run got the key
# before a sign-in that still worked, and all 88 starts on Claude on the PC ended in seconds with no
# Goalcraft. So the sign-in goes first; with the key alone only the limit is read, and agents are started
# only where Goalcraft is added to Claude Code itself (goalcraft_added).
CLAUDE_KEY = DIR / 'claude-token'
KEY_TOKEN = re.compile(r'sk-ant-oat\d{2}-[A-Za-z0-9_\-]{60,}')


def claude_key():
    try:
        k = CLAUDE_KEY.read_text(encoding='utf-8').strip()
        return k if k.startswith('sk-ant-') else None
    except OSError:
        return None


def claude_status():
    """What `claude auth status` says of Claude Code's own sign-in here, the key left out ({} when it can't
    be asked). It only reads it, costs nothing, and on a Mac asks for nothing in the keychain."""
    claude = find_claude()
    if not claude:
        return {}
    env = {k: v for k, v in os.environ.items() if k != 'CLAUDE_CODE_OAUTH_TOKEN'}
    try:
        r = subprocess.run([claude, 'auth', 'status'], env=env, capture_output=True, encoding='utf-8', errors='replace',
                           timeout=60, cwd=str(HOME), stdin=subprocess.DEVNULL, creationflags=NO_WINDOW)
        said = json.loads(r.stdout)
        return said if isinstance(said, dict) else {}
    except Exception:
        return {}


def goalcraft_added():
    """Whether Goalcraft is added to Claude Code itself for every folder (`claude mcp add --scope user`):
    such a server loads with the key too, unlike claude.ai's connectors."""
    try:
        servers = json.loads((HOME / '.claude.json').read_text(encoding='utf-8')).get('mcpServers') or {}
        return any('goalcraft.ai/mcp' in str(v.get('url') or '') for v in servers.values() if isinstance(v, dict))
    except Exception:
        return False


def claude_env():
    """The environment Claude Code runs with here: as it is while its sign-in works, else with the key in
    it, where there is one."""
    k = claude_key()
    return {**os.environ, 'CLAUDE_CODE_OAUTH_TOKEN': k} if k and not claude_signed_in() else None


def claude_runs():
    """Whether an agent started here with Claude Code reaches Goalcraft: Claude Code is signed in, or it has
    the key and Goalcraft's server of its own. When its status can't be asked, the start itself shows it."""
    k = claude_key()
    return claude_signed_in() or bool(k and not was_refused(k) and goalcraft_added())


# A terminal's control sequences: CSI (with its private markers ? < > =), OSC, and the short ESC ones.
TERM_SEQ = re.compile(r'\x1b\[([?<>=]?)([0-9;:]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b.|.', re.S)


def screen_of(raw):
    """What a terminal shows after raw, line by line. Claude Code (Ink) redraws only the cells that change:
    a cell that already holds the right character from an earlier frame is jumped over (ESC[10G), so the
    stream alone can lack a letter of the key ("sk-ant-" then "at01-…": the Mac, 18.12.2026, found by its
    agent). Replaying it on rows of cells gives the key whole."""
    rows, r, c = [[]], 0, 0
    for m in TERM_SEQ.finditer(raw):
        s = m.group(0)
        if m.group(3):  # CSI
            if m.group(1):
                continue
            nums = [int(x) if x.isdigit() else 0 for x in re.split('[;:]', m.group(2))] if m.group(2) else []
            first = nums[0] if nums and nums[0] else 1
            f = m.group(3)
            while len(rows) <= r:
                rows.append([])
            row = rows[r]
            if f == 'A':
                r = max(0, r - first)
            elif f in 'Be':
                r += first
            elif f in 'Ca':
                c += first
            elif f == 'D':
                c = max(0, c - first)
            elif f in 'G`':
                c = first - 1
            elif f in 'Hf':
                r, c = first - 1, (nums[1] if len(nums) > 1 and nums[1] else 1) - 1
            elif f == 'E':
                r, c = r + first, 0
            elif f == 'F':
                r, c = max(0, r - first), 0
            elif f == 'K':
                mode = nums[0] if nums else 0
                if mode == 0:
                    del row[c:]
                elif mode == 1:
                    row[:c + 1] = [' '] * min(len(row), c + 1)
                else:
                    row.clear()
            elif f == 'J':
                mode = nums[0] if nums else 0
                if mode == 0:
                    del row[c:]
                    del rows[r + 1:]
                elif mode in (2, 3):
                    rows = [[] for _ in range(r + 1)]
            continue
        if s.startswith('\x1b'):
            continue
        if s == '\r':
            c = 0
        elif s == '\n':
            r, c = r + 1, 0
        elif s == '\b':
            c = max(0, c - 1)
        elif s == '\t':
            c = (c // 8 + 1) * 8
        elif ord(s) >= 32:
            while len(rows) <= r:
                rows.append([])
            row = rows[r]
            if len(row) < c:
                row.extend(' ' * (c - len(row)))
            if c < len(row):
                row[c] = s
            else:
                row.append(s)
            c += 1
    return [''.join(row).rstrip() for row in rows]


def claude_in_terminal(args, found):
    """Run Claude Code in a pseudo-terminal, which its sign-in commands want: pty on macOS and Linux,
    pywinpty on Windows (installed here the first time). Until found(what it shows, line by line) gives
    something, it ends or 10 minutes pass. Returns what was found, its last lines with long code-like
    pieces hidden (under launchd or the Windows task nothing is printed), and why it couldn't run."""
    claude = find_claude()
    if not claude:
        return None, '', 'claude command not found'
    hide = lambda line: re.sub(r'[A-Za-z0-9_\-]{16,}', '…', line)
    if WINDOWS:
        try:
            from winpty import PtyProcess
        except ImportError:
            # Installed once, the first time a sign-in is asked for here (the person asked for it).
            py = pathlib.Path(sys.executable).with_name('python.exe')
            r = subprocess.run([str(py) if py.exists() else sys.executable, '-m', 'pip', 'install', '--user', '-q', 'pywinpty'],
                               capture_output=True, encoding='utf-8', errors='replace', timeout=600, creationflags=NO_WINDOW)
            log(f'claude: installed pywinpty (exit {r.returncode})' if not r.returncode else f'claude: pip install pywinpty: {r.stderr.strip()[-300:]}')
            try:
                import site, importlib
                importlib.invalidate_caches()
                if site.getusersitepackages() not in sys.path:
                    sys.path.append(site.getusersitepackages())
                from winpty import PtyProcess
            except ImportError:
                return None, '', 'it needs pywinpty on Windows, and installing it failed: run `pip install pywinpty` and try again'
        p = PtyProcess.spawn([claude, *args], dimensions=(50, 400))  # wide: a key on one line
        read, alive, stop = (lambda: p.read(4096)), p.isalive, (lambda: p.terminate(force=True))
    else:
        import codecs, fcntl, pty, select, struct, termios
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 50, 400, 0, 0))
        p = subprocess.Popen([claude, *args], stdin=slave, stdout=slave, stderr=slave, close_fds=True, start_new_session=True)
        os.close(slave)
        text = codecs.getincrementaldecoder('utf-8')('replace')  # a character split between two reads stays whole
        read = lambda: text.decode(os.read(master, 4096)) if select.select([master], [], [], 1)[0] else ''
        alive, stop = (lambda: p.poll() is None), p.kill
    raw, link, got, deadline = '', None, None, time.time() + 600
    try:
        while time.time() < deadline:
            try:
                chunk = read()
            except (EOFError, OSError):
                break
            if not chunk:
                if not alive():
                    break
                time.sleep(0.2)
                continue
            raw += chunk
            # Its sign-in link, for the person in a terminal, should the browser not open.
            m = re.search(r'https://\S*oauth/authorize\S*', '\n'.join(screen_of(raw)))
            if m and not link:
                link = m.group(0)
                print(f'If the browser didn\'t open, open: {link}', flush=True)
            got = found(screen_of(raw))
            if got:
                break
    finally:
        try:
            stop()
        except Exception:
            pass
    said = [hide(line.strip()) for line in screen_of(raw) if line.strip() and not line.strip().startswith('https://')]
    return got or found(screen_of(raw)), ' | '.join(said[-6:]), None


def get_claude_key():
    """Run `claude setup-token` and keep the year-long key it gives in CLAUDE_KEY, never printing it. It
    opens the browser on claude.ai: where that is signed in, it is done in seconds (the PC and the Mac,
    18.12.2026). The key is read from the screen as a terminal shows it (screen_of). None when it worked,
    else why not."""
    k, said, err = claude_in_terminal(['setup-token'], lambda lines: next((m.group(0) for m in map(KEY_TOKEN.search, lines) if m), None))
    if err:
        return err
    if not k:
        log(f'claude-key: no key came; it showed: {said}')
        return f'no key came; it showed: {said[-200:]}'
    CLAUDE_KEY.write_text(k, encoding='utf-8')
    if not WINDOWS:
        os.chmod(CLAUDE_KEY, 0o600)
    log(f'claude-key: Claude Code\'s year-long key is kept in {CLAUDE_KEY}')


def claude_login():
    """Sign Claude Code in as `claude auth login` does: the browser opens claude.ai on this computer, and
    the person confirms there if it asks. None when it is signed in after it, else why not."""
    _, said, err = claude_in_terminal(['auth', 'login'], lambda lines: None)
    if err or claude_status().get('loggedIn'):
        return err
    log(f'claude: still signed out after `claude auth login`; it showed: {said}')
    return f'still signed out; it showed: {said[-200:]}'


def claude_sign_in():
    """Claude Code's own sign-in (claudeAiOauth): its keychain entry on a Mac, its file
    (~/.claude/.credentials.json) on Windows and Linux. The Claude app keeps its own apart and doesn't
    renew this one: only Claude Code does, when it runs."""
    try:
        raw = keychain('Claude Code-credentials') if MAC else (HOME / '.claude' / '.credentials.json').read_text(encoding='utf-8')
        return json.loads(raw or '{}').get('claudeAiOauth') or {}
    except Exception:
        return {}


def claude_plan():
    """The Claude plan this sign-in is on, as claude.com/pricing names it (30.11.2026) by its tier: Pro,
    Max (5× Pro, its tier max_5x), Ultra (the one that was Max 20×, max_20x)."""
    o = claude_sign_in()
    m = re.search(r'max_(\d+)x', str(o.get('rateLimitTier') or ''))
    return ({'5': 'Max', '20': 'Ultra'}.get(m.group(1)) or f'Max {m.group(1)}×') if m else str(o.get('subscriptionType') or '').title() or None


def claude_token():
    """Claude Code's sign-in while it is still valid. Its access token lasts hours, and Claude Code renews
    it only when it runs; here it seldom does (only to wake an agent). So when it has run out, Claude Code
    is asked to renew it, at most hourly, by `claude mcp list`, which costs no tokens: it asks claude.ai
    for the account's connectors, and so renews the sign-in first. (`claude auth status` only reads it:
    in Claude Code 2.1.301 it says logged in and leaves an expired token as it is.) A sign-in whose renewal
    has run out too needs `claude auth login` (SIGN_IN_HINT). One Anthropic turned down counts as run out."""
    global renewed_at
    good = lambda o: o.get('expiresAt', 0) / 1000 > time.time() + 60 and not was_refused(o.get('accessToken'))
    o = claude_sign_in()
    if good(o):
        return o.get('accessToken')
    claude = find_claude()
    if not o or not claude or time.time() - renewed_at < RENEW_EVERY:
        return None
    renewed_at = time.time()
    run = lambda *args: subprocess.run([claude, *args], capture_output=True, encoding='utf-8', errors='replace',
                                       timeout=120, cwd=str(HOME), stdin=subprocess.DEVNULL, creationflags=NO_WINDOW)
    try:
        run('mcp', 'list')
    except Exception as e:
        log(f'limit: `{claude} mcp list` failed: {type(e).__name__}: {e}')
    o = claude_sign_in()
    if good(o):
        return o.get('accessToken')
    # Why it didn't renew, so a sign-out that `claude auth login` wouldn't fix can be told apart.
    try:
        r = run('auth', 'status')
        said = f'exit {r.returncode}, ' + ('loggedIn true' if '"loggedIn": true' in r.stdout else 'not logged in' if '"loggedIn": false' in r.stdout
                                         else (r.stderr.strip() or r.stdout.strip())[-200:].replace('\n', ' '))
    except Exception as e:
        said = f'{type(e).__name__}: {e}'
    log(f'limit: `{claude} mcp list` did not renew the sign-in (auth status: {said})')
    return None


KEY_WARN_DAYS = 3  # the board warns this long before the sign-in ends
key_getting = False  # a sign-in from the board under way


def claude_key_state():
    """For the board (the inventory's claude): whether agents started here with Claude Code reach Goalcraft
    (claude_runs), and until when its sign-in lasts; claude_key_expiring in its last KEY_WARN_DAYS (a
    sign-in lasts about a month whatever is done, and only a new one follows it)."""
    status, runs = claude_status(), claude_runs()
    if not runs:
        problem('claude_signed_out', 'error')
    until = (claude_sign_in().get('refreshTokenExpiresAt') or 0) / 1000 if status.get('loggedIn') else 0
    if until and until - time.time() < KEY_WARN_DAYS * 86400:
        problem('claude_key_expiring', 'warning', why=time.strftime('%Y-%m-%d', time.localtime(until)))
    else:
        problem('claude_key_expiring')
    return {'key': runs, **({'key_until': iso(until)} if until else {})}


def key_from_board(key):
    """The key button by this computer on the board: sign Claude Code in (claude_login), then say how it
    went: the board learns of it at once (the inventory) and the limit is read again; or
    claude_key_failed, with why."""
    global key_getting
    if key_getting:
        return
    key_getting = True
    try:
        log('claude: a sign-in asked from the board')
        problem('claude_key_failed')
        # In a process of its own: after a pseudo-terminal in this one (the PC, 21.12.2026, 08:46), every
        # program it started failed (OSError 9, invalid handle), so no agent ran until it was restarted.
        py = pathlib.Path(sys.executable).with_name('python.exe') if WINDOWS else pathlib.Path(sys.executable)
        r = subprocess.run([str(py) if py.exists() else sys.executable, str(pathlib.Path(__file__).resolve()), 'claude-login'],
                           stdin=subprocess.DEVNULL, capture_output=True, encoding='utf-8', errors='replace', timeout=1300,
                           env={**os.environ, 'PYTHONIOENCODING': 'utf-8'}, creationflags=NO_WINDOW)
        err = None if r.returncode == 0 else ((r.stdout.strip() or r.stderr.strip()).splitlines() or ['no answer'])[-1].removeprefix('Claude Code: ')[-250:]
        if err:
            log(f'claude: {err}')
            problem('claude_key_failed', 'error', why=err)
            return
        log('claude: signed in')
        problem('claude_signed_out')
        send_inventory(key)
        limit_next.pop('Claude', None)  # read now
    except Exception as e:
        log(f'claude: the sign-in: {type(e).__name__}: {e}')
        problem('claude_key_failed', 'error', why=f'{type(e).__name__}: {e}')
    finally:
        key_getting = False


def claude_key_usage():
    """The Claude limit as Claude Code itself is told it, for when only the key is left: the usage API wants
    a sign-in that may read the profile (user:profile), which the key can't (403). A one-word answer from
    Haiku, with no tools, settings or saved session (≈$0.0002, 18.12.2026), has a rate_limit_event with the
    week's share, whole (0.14), and the 5 hours' when that window is near. In the usage API's shape, or None
    (and when the key is turned down, claude_signed_out)."""
    claude = find_claude()
    if not claude:
        return None
    work = DIR / 'limit-run'  # an empty folder: no CLAUDE.md or project settings to read
    work.mkdir(exist_ok=True)
    cmd = [claude, '-p', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
           '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands',
           '--system-prompt', 'Reply with one word.', 'Hi']
    env = claude_env()
    try:
        r = subprocess.run(cmd, cwd=str(work), env=env, capture_output=True, encoding='utf-8', errors='replace',
                           timeout=120, stdin=subprocess.DEVNULL, creationflags=NO_WINDOW)
    except Exception as e:
        log(f'limit: with the key: {type(e).__name__}: {e}')
        return None
    info = None
    for line in r.stdout.splitlines():
        try:
            j = json.loads(line)
        except ValueError:
            continue
        if isinstance(j, dict) and j.get('type') == 'rate_limit_event':
            info = j.get('rate_limit_info') or {}
    if info is None:
        said = (r.stderr.strip() or r.stdout.strip())[-300:].replace('\n', ' ')
        log(f'limit: no limit in Claude Code\'s answer with the key (exit {r.returncode}): {said}')
        if re.search(r'Failed to authenticate|authentication_error|Not logged in|revoked', r.stdout + r.stderr, re.I) and env:
            refused[env['CLAUDE_CODE_OAUTH_TOKEN']] = (time.time(), 401)
        if re.search(r'401|403|authenticat|oauth|log ?in|token', said, re.I):
            if 'claude_signed_out' not in problems:
                log(f'limit: the key in {CLAUDE_KEY} was turned down: {SIGN_IN_HINT}')
            problem('claude_signed_out', 'error')
        return None
    windows = info.get('unifiedWindows') or {}
    shape = lambda w: ({'utilization': round(w['utilization'] * 100, 1), 'resets_at': iso(w['resetsAt']) if w.get('resetsAt') else None}
                       if isinstance(w, dict) and w.get('utilization') is not None else {})
    return {'seven_day': shape(windows.get('seven_day')), 'five_hour': shape(windows.get('five_hour'))}


def report_limit(key, show=False):
    """Read how much of the Claude plan's limit is used and send it to Goalcraft, with what every local
    session cost since the reading before and since the limit's week began."""
    global renewed_at
    token, u = claude_token(), None
    for _ in range(2):  # a sign-in turned down is renewed, if it can be, and asked with once more
        if not token:
            break
        req = urllib.request.Request('https://api.anthropic.com/api/oauth/usage', headers={
            'Authorization': f'Bearer {token}', 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': AGENT})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                u = json.load(r)
            break
        except urllib.error.HTTPError as e:
            log(f'limit: could not read it: {e}')
            if e.code == 429:
                return 'wait'
            if e.code not in (401, 403):
                return False
            refused[token] = (time.time(), e.code)
            renewed_at = 0  # asked to renew it now, whenever it last was
            token = claude_token()
        except Exception as e:
            log(f'limit: could not read it: {e}')
            return False
    if u is not None:
        pass
    elif token:
        return 'wait'  # the renewed one was turned down too
    elif claude_key() and not was_refused(claude_key()):
        u = claude_key_usage()
        if u is None:
            return 'signed out' if 'claude_signed_out' in problems else False
    elif was_refused(claude_sign_in().get('accessToken'), 403):
        return 'wait'  # signed in, only the limit isn't given to it
    else:
        if claude_sign_in():
            if 'claude_signed_out' not in problems:
                log(f'limit: {SIGN_IN_HINT}')  # once, not with every reading
            problem('claude_signed_out', 'error')
        return 'signed out'  # nothing to try again soon: at the next reading
    if token or claude_runs():
        problem('claude_signed_out')
    else:  # the key reads the limit, but agents don't reach Goalcraft with it
        if 'claude_signed_out' not in problems:
            log(f'limit: read with the key; {SIGN_IN_HINT}')
        problem('claude_signed_out', 'error')
    week, session = u.get('seven_day') or {}, u.get('five_hour') or {}
    # The percent to a tenth (utilization_precise, 17.4) where the answer has it: utilization is that
    # rounded up to a whole one (18), and at a few percent into the week that's a fifth off the $ rate.
    pct = lambda w: w.get('utilization_precise') if w.get('utilization_precise') is not None else w.get('utilization')
    if pct(week) is None:
        log('limit: no weekly limit in the answer')
        return False
    now = time.time()
    state = limit_state()
    before = state.get('at')
    cost = round(local_claude_cost(before, now), 4) if before else None
    # What every session here cost since this week of the limit began (a week before it resets): Goalcraft
    # adds up every computer's and divides the used percent by it. Read from the session files once a week
    # (or when the script starts in the middle of one), then each reading's cost since the one before added.
    resets, window = when(week.get('resets_at') or ''), None
    if resets:
        if state.get('claude_window') and abs(state['claude_window'] - resets) < 3600 and cost is not None:
            window = state.get('claude_window_cost', 0.0) + cost
        else:
            window = local_claude_cost(resets - 7 * 86400, now)
    row = {'app': 'claude', 'at': iso(now), 'week_percent': pct(week), 'week_resets_at': week.get('resets_at'),
           'session_percent': pct(session), 'session_resets_at': session.get('resets_at'), 'cost_usd': cost,
           **({'window_cost_usd': round(window, 4)} if window is not None else {}), 'plan': claude_plan()}
    if show:
        print(f'Claude: week {pct(week)}% (resets {week.get("resets_at")}), 5 hours {pct(session)}%'
              + (f', local sessions since the last reading ≈${cost:.2f}' if cost is not None else '')
              + (f', since the week began ≈${window:.2f}' if window is not None else ''))
    body = json.dumps({'limits': [row]}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, method='POST', headers={
        'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            json.load(r)
    except Exception as e:
        log(f'limit: could not send: {e}')
        return False
    save_limit_state(at=now, **({'claude_window': resets, 'claude_window_cost': window} if window is not None else {}))
    return True


def limit_state():
    try:
        return json.loads(LIMIT_STATE.read_text(encoding='utf-8'))
    except Exception:
        return {}


def save_limit_state(**changes):
    LIMIT_STATE.write_text(json.dumps({**limit_state(), **changes}), encoding='utf-8')


def antigravity_server():
    """Antigravity's language server on this computer, while the app runs: its local ports and the token
    the app itself uses with it (from the process's command line; it never leaves this computer)."""
    hub = antigravity_hub()
    if hub:
        return hub
    if WINDOWS:
        return antigravity_server_windows()
    try:
        ps = subprocess.run(['ps', '-axo', 'pid=,command='], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return None
    for line in ps.splitlines():
        if 'language_server' not in line or 'antigravity' not in line or '--csrf_token' not in line:
            continue
        pid = line.split()[0]
        token = line.split('--csrf_token', 1)[1].strip(' =').split()[0]
        try:
            out = subprocess.run(['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-p', pid], capture_output=True, text=True, timeout=10).stdout
        except Exception:
            continue
        ports = [l.split()[8].rsplit(':', 1)[1] for l in out.splitlines()[1:] if len(l.split()) > 8]
        return {'token': token, 'urls': [f'https://127.0.0.1:{p}' for p in ports]}
    return None


def antigravity_hub():
    """Antigravity from 2.34 on: its server runs as a hub that takes its token on stdin, not on the command
    line, and writes its ports and token to ~/.gemini/antigravity/daemon/hub_<port>.json. The newest such
    file whose port answers is the running one. From 2.42 on (21.12.2026) it has no https port (httpsPort 0),
    only the http one, on 127.0.0.1 as before."""
    files = sorted(glob.glob(str(HOME / '.gemini' / 'antigravity' / 'daemon' / 'hub_*.json')), key=os.path.getmtime, reverse=True)
    for f in files:
        try:
            d = json.loads(pathlib.Path(f).read_text(encoding='utf-8'))
            https, token, http = int(d.get('httpsPort') or 0), str(d['csrfToken']), d.get('httpPort')
            port = https or int(http)
        except Exception:
            continue
        try:
            socket.create_connection(('127.0.0.1', port), timeout=2).close()
        except OSError:
            continue
        return {'token': token, 'urls': [f'{"https" if https else "http"}://127.0.0.1:{port}'], 'http': http}
    return None


def antigravity_server_windows():
    """antigravity_server on Windows: the process from PowerShell, its ports from netstat."""
    try:
        ps = subprocess.run(['powershell', '-NoProfile', '-Command',
                             "Get-CimInstance Win32_Process -Filter \"Name like 'language_server%'\" | "
                             "ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"],
                            capture_output=True, text=True, errors='replace', timeout=30, creationflags=NO_WINDOW).stdout
    except Exception:
        return None
    for line in ps.splitlines():
        if 'antigravity' not in line.lower() or '--csrf_token' not in line:
            continue
        pid = line.split()[0]
        token = line.split('--csrf_token', 1)[1].strip(' ="').split()[0].strip('"')
        try:
            out = subprocess.run(['netstat', '-ano', '-p', 'TCP'], capture_output=True, text=True, errors='replace', timeout=20, creationflags=NO_WINDOW).stdout
        except Exception:
            continue
        ports = [l.split()[1].rsplit(':', 1)[1] for l in out.splitlines()
                 if len(l.split()) >= 5 and l.split()[3].upper() == 'LISTENING' and l.split()[4] == pid and l.split()[1].startswith(('127.0.0.1:', '0.0.0.0:'))]
        return {'token': token, 'urls': [f'https://127.0.0.1:{p}' for p in ports]}
    return None


def quota_of(name):
    """Which of Antigravity's quotas a model counts against, by its label ("Gemini 4 Neon (Medium)") or
    by the model a call logged ("gemini-4-neon-medium"): the Gemini models share one (Gemini 4 Argon's own
    went on 23.11.2026), Claude and GPT share one."""
    n = name.lower().replace(' ', '-')
    # The Gemini group also holds Antigravity's orchestrators.
    return 'gemini' if n.startswith('gemini') or n.startswith('orchestrator') else 'claude-gpt'


def antigravity_cost(since, until):
    """What every Antigravity conversation here cost at API prices between two moments, by quota."""
    total = {}
    for f in glob.glob(str(ANTIGRAVITY / '*.db')):
        if os.path.getmtime(f) < since:
            continue
        for t, model, u in antigravity_calls(f):
            if since < t <= until:
                q = quota_of(model)
                total[q] = total.get(q, 0.0) + (gemini_cost(model, u, t) or 0.0)
    return total


def report_antigravity_limit(key, show=False):
    """Read how much of each of Antigravity's quotas is used (as its app shows them, per group of models)
    and send the weekly ones to Goalcraft, each with what its models cost here since the reading before."""
    import ssl
    server = antigravity_server()
    if not server:
        return False  # the app isn't running: nothing to read, and nothing to log every reading
    problem('antigravity_off')  # it runs: a warning from when it didn't goes
    ctx = ssl.create_default_context()
    ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE  # its own certificate, on 127.0.0.1
    def ask(method, body=b'{}'):
        for url in server['urls']:
            req = urllib.request.Request(f'{url}/exa.language_server_pb.LanguageServerService/{method}',
                                         data=body, method='POST', headers={'Content-Type': 'application/json', 'Connect-Protocol-Version': '1',
                                                                              'X-Codeium-Csrf-Token': server['token']})
            try:
                with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
                    return json.load(r)
            except Exception:
                continue
        return None
    # Each quota (a group of models) with its weekly and 5-hour limits, as the app's Models settings
    # show them: { quota: { 'weekly': {remainingFraction, resetTime}, '5h': … } }. Nothing left comes as
    # no remainingFraction at all (a zero is left out), not as 0.
    quotas = {}
    # forceRefresh: an app that has run for hours otherwise answers with what it read long ago (on
    # 19.11.2026 the PC sent 5.7% used while its Models settings showed 13%). It makes the app ask Google,
    # so at most every AG_REFRESH_EVERY (and for the limit command); in between, what the app has.
    def quota_summary(force):
        s = ask('RetrieveUserQuotaSummary', b'{"forceRefresh": true}' if force else b'{}')
        got = bool(((s or {}).get('response') or {}).get('groups'))
        if force and got:
            save_limit_state(antigravity_refreshed_at=time.time())
        return s if got else None
    force = show or time.time() - (limit_state().get('antigravity_refreshed_at') or 0) >= AG_REFRESH_EVERY
    summary = quota_summary(force) or (None if force else quota_summary(True))
    for g in ((summary or {}).get('response') or {}).get('groups') or []:
        name = str(g.get('displayName', '')).lower()
        for b in g.get('buckets') or []:
            bucket = str(b.get('bucketId', '')).lower()
            q = 'claude-gpt' if bucket.startswith('3p') or 'claude' in name or 'gpt' in name else 'gemini'
            if b.get('resetTime') and b.get('window') in ('weekly', '5h'):
                quotas.setdefault(q, {})[b['window']] = {'remainingFraction': b.get('remainingFraction', 0), 'resetTime': b['resetTime']}
    # The plan the account is on, as Antigravity names it ("Google AI Pro").
    status = ask('GetUserStatus')
    tier = (((status or {}).get('userStatus') or {}).get('userTier') or {}).get('name') or None
    if not quotas:
        # An older Antigravity: only each model's quota, the window that binds now (weekly if it resets
        # more than a day ahead).
        if not status:
            log('limit: Antigravity is running but did not answer')
            return False
        for c in ((status.get('userStatus') or {}).get('cascadeModelConfigData') or {}).get('clientModelConfigs', []):
            qi = c.get('quotaInfo') or {}
            resets = when(qi.get('resetTime') or '')
            if resets:
                window = 'weekly' if resets - time.time() > 86400 else '5h'
                quotas.setdefault(quota_of(str(c.get('label', ''))), {}).setdefault(
                    window, {'remainingFraction': qi.get('remainingFraction', 0), 'resetTime': qi['resetTime']})
    now = time.time()
    before = limit_state().get('antigravity_at')
    costs = antigravity_cost(before, now) if before else {}
    rows = []
    used = lambda qi: round((1 - qi['remainingFraction']) * 100, 2)
    for q, windows in quotas.items():
        week, five = windows.get('weekly'), windows.get('5h')
        if show:
            print(f'Antigravity {q}: ' + ', '.join(f'{w} {used(qi)}% used, resets {qi["resetTime"]}' for w, qi in windows.items())
                  + (f'; since the last reading ≈${costs.get(q, 0):.2f}' if before else ''))
        if not week:
            continue  # the board spreads a week's limit over a week of runs: no week, nothing to send
        # What its models cost here since its window began (a week before it resets): the board divides
        # the used percent by it, exact from the first reading.
        resets = when(week['resetTime'])
        window = antigravity_cost(resets - 7 * 86400, now).get(q, 0.0) if resets else 0.0
        rows.append({'app': 'antigravity', 'quota': q, 'at': iso(now), 'week_percent': used(week), 'week_resets_at': week['resetTime'],
                     **({'session_percent': used(five), 'session_resets_at': five['resetTime']} if five else {}),
                     'cost_usd': round(costs.get(q, 0.0), 4) if before else None, 'window_cost_usd': round(window, 4), 'plan': tier})
        if show:
            print(f'  {q}: its models cost ≈${window:.2f} here since the week began')
    if not rows:
        save_limit_state(antigravity_at=now)
        return True
    req = urllib.request.Request(ENDPOINT, data=json.dumps({'limits': rows}).encode(), method='POST', headers={
        'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            json.load(r)
    except Exception as e:
        log(f'limit: could not send Antigravity: {e}')
        return False
    save_limit_state(antigravity_at=now)
    return True


def totals(kinds):
    """A run's tokens by kind, with the sum of all of them and of all but the re-reads from the cache."""
    total = sum(kinds.values())
    return {**kinds, 'tokens': total, 'new_tokens': total - kinds['cache_read_tokens']}


def codex_window(rl):
    """Of Codex's limits as it logged them, the one a run's share is counted against: the week's (or the
    month's) window, primary or secondary (a plan with a 5-hour limit has the week's in secondary), else
    whichever it logged."""
    slots = [w for w in (rl.get('primary') or {}, rl.get('secondary') or {}) if w.get('used_percent') is not None]
    long = [w for w in slots if (w.get('window_minutes') or 0) >= 1440]
    return min(long, key=lambda w: w['window_minutes']) if long else (slots[0] if slots else {})


def codex_usage(item):
    """Runs of a Codex thread from its rollout file: the running token totals, and the plan's limit
    as Codex last saw it."""
    files = glob.glob(str(CODEX_SESSIONS / '*' / '*' / '*' / f'rollout-*{item["session"]}.jsonl'))
    since = time.time() - USAGE_DAYS * 86400
    out = []
    for f in files:
        if os.path.getmtime(f) < since:
            continue
        points, model = [], None
        with open(f, encoding='utf-8', errors='ignore') as fh:
            for line in fh:
                # The thread's model: set when the thread starts, and again when it changes.
                if '"thread_settings_applied"' in line or '"turn_context"' in line:
                    try:
                        pl = json.loads(line).get('payload') or {}
                        model = (pl.get('thread_settings') or pl).get('model') or model
                    except Exception:
                        pass
                    continue
                if '"token_count"' not in line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                pl = d.get('payload') or {}
                total = (pl.get('info') or {}).get('total_token_usage')
                t = when(d.get('timestamp') or '')
                if pl.get('type') == 'token_count' and total and t is not None:
                    points.append((t, total, codex_window(pl.get('rate_limits') or {}), model))
        before, limit_before = {}, None
        known = next((p[3] for p in points if p[3]), None)
        for run in split_runs(points):
            end = run[-1][1]
            d = {k: end.get(k, 0) - before.get(k, 0) for k in ('input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens')}
            before = end
            limit = run[-1][2]
            used = limit.get('used_percent')
            # What this run took of the limit: its rise since the run before (none across a reset).
            took = used - limit_before if used is not None and limit_before is not None and used >= limit_before else None
            limit_before = used if used is not None else limit_before
            if run[-1][0] < since:
                continue
            read, write = max(0, d['cached_input_tokens']), max(0, d['cache_write_input_tokens'])
            kinds = {'input_tokens': max(0, d['input_tokens'] - read - write), 'cache_read_tokens': read,
                     'cache_write_tokens': write, 'output_tokens': max(0, d['output_tokens'])}
            # A run that began before Codex logged the thread's model: the model the thread uses.
            model_ = run[-1][3] or known
            pr = price(model_, OPENAI_PRICES)
            cost = None if pr is None else (kinds['input_tokens'] * pr[0] + kinds['output_tokens'] * pr[1]
                                            + read * pr[2] + write * pr[3]) / 1e6
            out.append({'agent': item['agent'], 'funnel_id': item['funnel_id'], 'app': 'codex',
                        'run_key': f'{item["session"]}:{int(run[0][0])}', 'model': model_,
                        'started_at': iso(run[0][0]), 'ended_at': iso(run[-1][0]), **totals(kinds),
                        'cost_usd': round(cost, 4) if cost is not None else None, 'limit_percent': used,
                        'limit_used': took, 'limit_window_minutes': limit.get('window_minutes')})
    return out


def proto(b):
    """A protobuf message as {field: [values]}: ints for varints, bytes for everything length-delimited."""
    out, i = {}, 0

    def varint():
        nonlocal i
        r = shift = 0
        while True:
            x = b[i]
            i += 1
            r |= (x & 0x7f) << shift
            shift += 7
            if x < 0x80:
                return r
    while i < len(b):
        key = varint()
        field, kind = key >> 3, key & 7
        if kind == 0:
            v = varint()
        elif kind == 2:
            n = varint()
            v, i = b[i:i + n], i + n
        elif kind == 1:
            v, i = None, i + 8
        elif kind == 5:
            v, i = None, i + 4
        else:
            break
        out.setdefault(field, []).append(v)
    return out


def first(msg, *path):
    """The value at a path of fields in a protobuf message, or None."""
    for n, f in enumerate(path):
        v = (msg.get(f) or [None])[0]
        if v is None or n == len(path) - 1:
            return v
        msg = proto(v)


def antigravity_calls(f, facts=False):
    """An Antigravity conversation's model calls, oldest first: (time, model, usage), the time being that
    of the step each call ended on. Usage fields (ModelUsageStats): 2 input, 3 output with thinking,
    4 cache writes, 5 cache reads."""
    import sqlite3
    # Read-only but with its write-ahead log, where the newest calls wait until Antigravity folds them
    # in; as an immutable file (the log left out) if that can't be opened.
    when_, calls = None, None
    for mode in ('ro', 'ro&immutable=1'):
        try:
            db = sqlite3.connect(f'file:{f}?mode={mode}', uri=True)
            when_ = {idx: first(proto(meta or b''), 1, 1) for idx, meta in db.execute('select idx, metadata from steps')}
            calls = db.execute('select data from gen_metadata order by idx').fetchall()
            db.close()
            break
        except Exception as e:
            err = e
    if calls is None:
        log(f'usage: antigravity {pathlib.Path(f).stem}: {err}')
        return []
    points = []
    for (data,) in calls:
        call = proto(proto(data).get(1, [b''])[0])
        usage = proto(first(call, 17, 2) or b'')
        model = (call.get(19) or [b''])[0].decode('utf-8', 'replace')
        facts_ = {}
        for kv in call.get(20, []):
            kv = proto(kv)
            facts_[(kv.get(1) or [b''])[0].decode('utf-8', 'replace')] = (kv.get(2) or [b''])[0].decode('utf-8', 'replace')
        step = facts_.get('last_step_index', '')
        t = when_.get(int(step)) if step.isdigit() else None
        if t and usage:
            points.append((t, model, usage, facts_) if facts else (t, model, usage))
    return sorted(points, key=lambda p: p[0])


def gemini_cost(model, u, t=None):
    """One Antigravity model call at API prices as of its time t, or None for a model with no price. Its
    Claude models ("claude-opus-5-5-medium") at Anthropic's (PRICES): until 2026-11-30.3 they had none, so
    a run there showed no cost and Antigravity's Claude quota had no rate a $."""
    day = time.strftime('%Y-%m-%d', time.gmtime(t if t is not None else time.time()))
    table = {**PRICES, **GEMINI_PRICES}
    for since, changed in GEMINI_PRICES_FROM:
        if day >= since:
            table.update(changed)
    alias = price(model, GEMINI_ALIASES)
    pr = price(alias or model, table)
    if pr is None:
        return None
    n = lambda field: (u.get(field) or [0])[0]
    return ((n(2) + n(4)) * pr[0] + n(3) * pr[1] + n(5) * pr[2]) / 1e6


def antigravity_usage(item):
    """Runs of a Gemini agent in Google Antigravity: its conversations (antigravity_owner), each model
    call's tokens and the time of the step it ended on."""
    since = time.time() - USAGE_DAYS * 86400
    out = []
    for f in antigravity_conversations(item, since):
        cascade = pathlib.Path(f).stem
        points = antigravity_calls(f)
        for run in split_runs(points):
            if run[-1][0] < since:
                continue
            kinds = {'input_tokens': 0, 'cache_read_tokens': 0, 'cache_write_tokens': 0, 'output_tokens': 0}
            cost, models = 0.0, {}
            for at, model, u in run:
                n = lambda field: (u.get(field) or [0])[0]
                kinds['input_tokens'] += n(2)
                kinds['output_tokens'] += n(3)
                kinds['cache_write_tokens'] += n(4)
                kinds['cache_read_tokens'] += n(5)
                models[model] = models.get(model, 0) + 1
                c = gemini_cost(model, u, at)
                cost = None if c is None or cost is None else cost + c
            out.append({'agent': item['agent'], 'funnel_id': item['funnel_id'], 'app': 'antigravity',
                        'run_key': f'{cascade}:{int(run[0][0])}', 'model': max(models, key=models.get),
                        'started_at': iso(run[0][0]), 'ended_at': iso(run[-1][0]), **totals(kinds),
                        'cost_usd': round(cost, 4) if cost is not None else None})
    return out


# Grok Bot (bots that run in the cloud): what they use is on its servers, per bot and per day, read with
# the app's own sign-in. It is encrypted as Electron's safeStorage does it: on a Mac with a key kept in
# the keychain, on Windows with a key that Windows itself keeps for this user (DPAPI).
GROK_BOT = APP_DATA / 'Grok Bot'
GROK_API = 'https://api2.cursor.sh/aiserver.v1.DashboardService/'
GROK_STATE = DIR / 'grok.json'  # the days read, sent again when the servers can't be reached or a new week has begun


def grok_token():
    """Grok Bot's sign-in on this computer, while it is still valid (the app renews it while it runs)."""
    import base64
    if not (MAC or WINDOWS):
        return None
    try:
        accounts = json.loads(json.loads((GROK_BOT / 'sand-secrets.json').read_text(encoding='utf-8'))['cursor-accounts'])
    except Exception:
        return None  # no Grok Bot on this computer: its keychain entry isn't asked for
    account = accounts['accounts'].get(accounts.get('active')) or next(iter(accounts['accounts'].values()), {})
    raw = base64.b64decode(account.get('cursor-access-token', ''))
    if raw[:3] != b'v10':
        return None
    if WINDOWS:
        try:
            state = json.loads((GROK_BOT / 'Local State').read_text(encoding='utf-8'))
            key = windows_unprotect(base64.b64decode(state['os_crypt']['encrypted_key'])[5:])  # after "DPAPI"
            # Electron's safeStorage on Windows: AES-256-GCM, a 12-byte nonce first and the 16-byte tag last.
            token = windows_aes_gcm(key, raw[3:15], raw[15:-16], raw[-16:]).decode(errors='replace').strip()
        except Exception as e:
            log(f'Grok Bot: could not open its sign-in: {e}')
            return None
    else:
        pw = keychain('Grok Bot Safe Storage')
        if not pw:
            return None
        # Electron's safeStorage on macOS: AES-128-CBC, the key from the keychain's password.
        key = hashlib.pbkdf2_hmac('sha1', pw.encode(), b'saltysalt', 1003, 16)
        out = subprocess.run(['openssl', 'enc', '-d', '-aes-128-cbc', '-K', key.hex(), '-iv', (b' ' * 16).hex()],
                             input=raw[3:], capture_output=True, timeout=15)
        token = out.stdout.decode(errors='replace').strip()
    try:
        claims = json.loads(base64.urlsafe_b64decode(token.split('.')[1] + '=='))
    except Exception:
        return None
    return token if claims.get('exp', 0) > time.time() + 60 else None


def windows_unprotect(data):
    """Windows' own decryption of what was encrypted for this user (CryptUnprotectData)."""
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_char))]
    buf = ctypes.create_string_buffer(data, len(data))
    src, out = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    if not ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        raise OSError('Windows refused to decrypt the key')
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        ctypes.windll.kernel32.LocalFree(out.data)


def windows_aes_gcm(key, nonce, data, tag):
    """AES-GCM decryption with Windows' own cryptography (BCrypt): Python's standard library has none."""
    import ctypes
    from ctypes import wintypes

    class AuthInfo(ctypes.Structure):  # BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO
        _fields_ = [('cbSize', wintypes.ULONG), ('dwInfoVersion', wintypes.ULONG), ('pbNonce', ctypes.c_void_p),
                    ('cbNonce', wintypes.ULONG), ('pbAuthData', ctypes.c_void_p), ('cbAuthData', wintypes.ULONG),
                    ('pbTag', ctypes.c_void_p), ('cbTag', wintypes.ULONG), ('pbMacContext', ctypes.c_void_p),
                    ('cbMacContext', wintypes.ULONG), ('cbAAD', wintypes.ULONG), ('cbData', ctypes.c_ulonglong),
                    ('dwFlags', wintypes.ULONG)]
    bcrypt = ctypes.windll.bcrypt

    def ok(status):
        if status:
            raise OSError(f'BCrypt error {status & 0xffffffff:#x}')
    alg, handle = ctypes.c_void_p(), ctypes.c_void_p()
    ok(bcrypt.BCryptOpenAlgorithmProvider(ctypes.byref(alg), 'AES', None, 0))
    try:
        mode = 'ChainingModeGCM'.encode('utf-16-le') + b'\0\0'
        ok(bcrypt.BCryptSetProperty(alg, 'ChainingMode', mode, len(mode), 0))
        ok(bcrypt.BCryptGenerateSymmetricKey(alg, ctypes.byref(handle), None, 0, key, len(key), 0))
        n, t = ctypes.create_string_buffer(nonce, len(nonce)), ctypes.create_string_buffer(tag, len(tag))
        info = AuthInfo(ctypes.sizeof(AuthInfo), 1, ctypes.cast(n, ctypes.c_void_p), len(nonce), None, 0,
                        ctypes.cast(t, ctypes.c_void_p), len(tag), None, 0, 0, 0, 0)
        out, got = ctypes.create_string_buffer(len(data)), wintypes.ULONG()
        ok(bcrypt.BCryptDecrypt(handle, data, len(data), ctypes.byref(info), None, 0, out, len(data), ctypes.byref(got), 0))
        return out.raw[:got.value]
    finally:
        if handle:
            bcrypt.BCryptDestroyKey(handle)
        bcrypt.BCryptCloseAlgorithmProvider(alg, 0)


def grok_call(token, method, body, api=None):
    req = urllib.request.Request((api or GROK_API) + method, data=json.dumps(body).encode(), method='POST', headers={
        'Authorization': f'Bearer {token}', 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


GROK_STEP = 50  # ppm of the weekly limit (0.005%): less is the servers' rounding, which sways a bot's day by a few ppm
# Grok Bot's requests, as its plan bills them, by kind of token: the row's field and the price in $ per
# million (xAI's for grok-4.7). The plan's limit goes by just these prices: on 20-22 November 2026 every
# day's requests at them came to $4.00 per 1% of the Super plan's weekly limit.
GROK_TOKENS = {'prompt-text-tokens': ('input_tokens', 2.0), 'cache-write-text-tokens': ('cache_write_tokens', 2.0),
               'cached-prompt-text-tokens': ('cache_read_tokens', 0.5), 'completion-text-tokens': ('output_tokens', 6.0)}
GROK_BILLING = 'https://cursor.com/api/dashboard/v2/query-billing-items'


def grok_requests(token, since, until):
    """Grok Bot's requests from since to until (the plan's billing items, as its usage page lists them):
    each one's time, id and tokens by kind. They don't say which bot made them. The dashboard takes the
    same sign-in as Grok Bot's servers, given as the website's session (<user>::<token>)."""
    user = json.loads(base64.urlsafe_b64decode(token.split('.')[1] + '=='))['sub'].split('|')[-1]
    stamp = lambda t: time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(t))
    out, cursor = [], None
    for _ in range(100):
        q = {'scope': 'user', 'startTime': stamp(since), 'endTime': stamp(until), 'pageSize': 500, **({'cursor': cursor} if cursor else {})}
        req = urllib.request.Request(GROK_BILLING + '?' + urllib.parse.urlencode(q), headers={
            'Cookie': f'WorkosCursorSessionToken={urllib.parse.quote(user)}%3A%3A{token}'})
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r)
        out += [{'id': i['billingItemId'], 'at': iso_time(i['eventTime']), 'usage': i.get('usage') or {}}
                for i in page.get('data') or [] if i.get('product') == 'grok-bot' and i.get('billingItemId')]
        more = page.get('pagination') or {}
        if not more.get('hasMore') or not more.get('nextCursor'):
            break
        cursor = more['nextCursor']
    return out


def iso_time(s):
    """Seconds since 1970 of an ISO time in UTC ("2026-11-22T04:16:35.780Z")."""
    whole, _, frac = s.rstrip('Z').partition('.')
    return calendar.timegm(time.strptime(whole, '%Y-%m-%dT%H:%M:%S')) + float('0.' + (frac or '0'))


def grok_rows():
    """Every Grok Bot bot's use: its share of the plan's weekly limit, as the app shows it
    (GetGrokBotUsageBreakdown). Since 7 November 2026 the servers give no tokens per bot any more
    (GetDailySpendByCategory answers nothing), only this share, a total for each day (UTC) of the current
    week, which they bring up to date every two minutes or so while a bot works. So each reading
    (every USAGE_EVERY) is compared with the one before: what a bot's day grew by since is a row of its
    own, from that reading to this one, and the board gives it to the run it falls in. What a day had
    before this computer first read it is one more row, from the day's start to that reading. The
    readings and rows are kept (GROK_STATE): rows are sent again for USAGE_DAYS, and the servers give
    nothing of a week gone. A day split by the week's reset is in each week. A bot's "dreams"
    (dream-<bot id>-...) count as the bot's. None when they can't be asked."""
    token = grok_token()
    if not token:
        return None
    now = time.time()
    status = grok_call(token, 'GetSandUsageStatus', {})
    week = grok_call(token, 'GetGrokBotUsageBreakdown', {}).get('weeklyLimitPpm') or {}
    start, end = int(week.get('periodStartMs') or 0) / 1000, int(week.get('periodEndMs') or 0) / 1000
    days = {}
    for d in week.get('byBot', []):
        bot = re.sub(r'^dream-([0-9a-f-]{36})-\d+$', r'\1', d.get('botId') or '')
        day = int(d.get('dayMs') or 0) / 1000
        if not bot or not day:
            continue
        k = f'grokbot:{bot}:{int(day)}:{int(start)}'
        r = days.setdefault(k, {'bot': bot, 'start': max(day, start), 'end': min(day + 86399, end or now), 'ppm': 0})
        r['ppm'] += int(d.get('ppm') or 0)
    try:
        old = json.loads(GROK_STATE.read_text(encoding='utf-8'))
    except Exception:
        old = {}
    # track: each day's reading the rows go from ('at', 'ppm'), and when this computer first read it ('from').
    track, slots, polled = old.get('track') or {}, old.get('slots') or {}, old.get('polled')
    if not start or (not days and any(k.endswith(f':{int(start)}') for k in track)):
        # An answer without the week's days read before: not taken (it would drop the readings).
        raise RuntimeError('Grok Bot gave no days of this week')
    for k, d in days.items():
        t = track.get(k)
        if not t and polled:
            # A day not there at the reading before had nothing then (or at its start).
            t = {'at': max(polled, d['start']), 'ppm': 0, 'from': max(polled, d['start'])}
        if not t:
            track[k] = {'at': now, 'ppm': d['ppm'], 'from': now}
            continue
        grew = d['ppm'] - t['ppm']
        if grew >= GROK_STEP:
            slots.setdefault(k, []).append({'start': t['at'], 'end': now, 'ppm': grew})
            t = {**t, 'ppm': d['ppm']}
        # A row goes from the reading before this one, even when that one didn't move it: the base stays.
        track[k] = {**t, 'at': now}
    track = {k: v for k, v in track.items() if k in days}
    slots = {k: v for k, v in slots.items() if k in days}
    # The week's requests, all bots', added up by day (kept; each reading asks only from half an hour
    # before the one before, for requests listed late): what a row's share of its day's percent took of
    # each kind of token, and so its cost at xAI's prices.
    mix, seen, fetched = old.get('mix') or {}, old.get('seen') or {}, old.get('fetched')
    if (old.get('week') or start) != start:
        mix, seen, fetched = {}, {}, None
    try:
        since = max(start, fetched - 1800) if fetched else start
        for q in grok_requests(token, since, now):
            if q['id'] in seen or q['at'] < start:
                continue
            seen[q['id']] = q['at']
            bucket = mix.setdefault(f'{int(q["at"] // 86400 * 86400)}:{int(start)}', {})
            for kind, n in q['usage'].items():
                if kind in GROK_TOKENS:
                    bucket[kind] = bucket.get(kind, 0) + int(n)
        seen = {i: t for i, t in seen.items() if t >= now - 3600}
        fetched = now
    except Exception as e:
        log(f'usage: Grok Bot requests: {e}')
    day_ppm = {}
    for k, d in days.items():
        b = k.split(':', 2)[2]
        day_ppm[b] = day_ppm.get(b, 0) + d['ppm']

    def priced(k, ppm):
        """A row's tokens by kind and cost: its share of all bots' percent that day, of that day's requests."""
        b = k.split(':', 2)[2]
        if not mix.get(b) or not day_ppm.get(b):
            return {}
        share = ppm / day_ppm[b]
        kinds = {GROK_TOKENS[kind][0]: round(n * share) for kind, n in mix[b].items()}
        return {'kinds': kinds, 'cost': sum(n * share * GROK_TOKENS[kind][1] for kind, n in mix[b].items()) / 1e6}

    rows = []
    for k, d in days.items():
        mine = slots.get(k, [])
        left = d['ppm'] - sum(s['ppm'] for s in mine)
        if left >= GROK_STEP:
            rows.append({'key': k, 'bot': d['bot'], 'start': d['start'], 'end': min(d['end'], max(d['start'], track[k]['from'])),
                         'ppm': left, **priced(k, left)})
        rows += [{'key': f'{k}:{int(s["start"])}', 'bot': d['bot'], 'start': s['start'], 'end': s['end'], 'ppm': s['ppm'],
                  **priced(k, s['ppm'])} for s in mine]
    since = now - (USAGE_DAYS + 8) * 86400
    rows += [r for r in old.get('rows', []) if r.get('key') and 'ppm' in r and r['end'] >= since
             and r['key'].split(':')[3:4] != [str(int(start))]]
    return {'percent': status.get('usagePercent'), 'resets': status.get('nextResetTimestampUtc'), 'rows': rows,
            'track': track, 'slots': slots, 'polled': now, 'week': start, 'mix': mix, 'seen': seen, 'fetched': fetched}


def grok_usage(item, read):
    """A Grok agent's use in Grok Bot, from what grok_rows read: its share of the plan's weekly limit,
    and the tokens and cost that share took of its day's requests (none when they couldn't be read)."""
    out = []
    for d in read['rows'] if read else []:
        if d.get('bot') != item['session'] or 'ppm' not in d:
            continue
        kinds = d.get('kinds') or {}
        total = sum(kinds.values())
        out.append({'agent': item['agent'], 'funnel_id': item['funnel_id'], 'app': 'grok', 'model': 'grok-bot',
                    'run_key': d['key'], 'started_at': iso(d['start']), 'ended_at': iso(min(d['end'], time.time())),
                    **kinds, 'tokens': total, 'new_tokens': total - kinds.get('cache_read_tokens', 0),
                    'cost_usd': round(d['cost'], 4) if d.get('cost') is not None else None, 'limit_used': round(d['ppm'] / 1e4, 4),
                    'limit_percent': read.get('percent'), 'limit_window_minutes': 7 * 1440})
    return out


def grok_read():
    """grok_rows, kept for when the servers can't be reached (so its days aren't dropped meanwhile)."""
    try:
        read = grok_rows()
    except Exception as e:
        log(f'usage: Grok Bot: {e}')
        read = None
    if read:
        GROK_STATE.write_text(json.dumps(read))
        return read
    try:
        return json.loads(GROK_STATE.read_text(encoding='utf-8'))
    except Exception:
        return None


def report_grok_limit(key, show=False):
    """Read how much of the Grok Bot plan's weekly limit is used and send it to Goalcraft."""
    token = grok_token()
    if not token:
        return False  # no Grok Bot on this computer, or signed out: nothing to read
    try:
        status = grok_call(token, 'GetSandUsageStatus', {})
    except Exception as e:
        log(f'limit: could not read Grok Bot: {e}')
        return False
    if status.get('usagePercent') is None:
        return False
    row = {'app': 'grok', 'at': iso(time.time()), 'week_percent': round(status['usagePercent'], 2),
           'week_resets_at': status.get('nextResetTimestampUtc'), 'plan': status.get('cursorPlanName') or None}
    if show:
        print(f'Grok Bot: {row["week_percent"]}% of the week used (resets {row["week_resets_at"]})')
    req = urllib.request.Request(ENDPOINT, data=json.dumps({'limits': [row]}).encode(), method='POST', headers={
        'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            json.load(r)
    except Exception as e:
        log(f'limit: could not send Grok Bot: {e}')
        return False
    return True


# Kimi (the Kimi app's Work mode): its agent runs here as Kimi Code, one folder per conversation, each
# with a record of every model call and its tokens.
KIMI_SESSIONS = APP_DATA / 'kimi-desktop' / 'daimon-share' / 'daimon' / 'runtime' / 'kimi-code' / 'home' / 'sessions'


def kimi_owner(conv):
    """Whose Kimi conversation this is: the agent and funnel its own Goalcraft calls name most often
    (as antigravity_owner). A call is any {...} with both, in either order and either quotes, however
    deeply escaped: the app's own tool calls, or, when the app gives the agent no Goalcraft tools (as
    from 21 November), the agent's own scripts' (`python mcp_client.py goalcraft call set_agent_state
    "{\"funnel_id\":...,\"agent\":...}"`, `args={'funnel_id':...,'agent':...}`)."""
    import collections
    import re
    agent = re.compile(r'''["']agent["']\s*:\s*["']([a-z0-9_-]+)["']''')
    funnel = re.compile(r'''["']funnel_id["']\s*:\s*["']([a-z0-9-]+)["']''')
    calls = collections.Counter()
    for f in glob.glob(str(pathlib.Path(conv) / 'agents' / '*' / 'wire.jsonl')):
        raw = pathlib.Path(f).read_text(encoding='utf-8', errors='replace').replace(chr(92), '')  # no backslashes
        for m in re.finditer(r'\{([^{}]*)\}', raw):
            a, fu = agent.search(m.group(1)), funnel.search(m.group(1))
            if a and fu:
                calls[(a.group(1), fu.group(1))] += 1
    return calls.most_common(1)[0][0] if calls else None


def kimi_cost(model, u):
    m = (model or '').lower()
    p = next((v for k, v in KIMI_PRICES.items() if m.startswith(k)), None)
    if not p:
        return None
    return (u.get('inputOther', 0) * p[0] + u.get('inputCacheCreation', 0) * p[0] + u.get('output', 0) * p[1]
            + u.get('inputCacheRead', 0) * p[2]) / 1e6


def kimi_usage(item):
    """Runs of a Kimi agent in the Kimi app: its conversations' model calls (the main agent's and its
    helpers'), with their tokens, split where it paused."""
    since = time.time() - USAGE_DAYS * 86400
    out = []
    for conv in glob.glob(str(KIMI_SESSIONS / '*' / 'conv-*')):
        if os.path.getmtime(conv) < since or kimi_owner(conv) != (item['agent'], item['funnel_id']):
            continue
        points = []
        for f in glob.glob(str(pathlib.Path(conv) / 'agents' / '*' / 'wire.jsonl')):
            for line in open(f, encoding='utf-8', errors='replace'):
                if '"usage.record"' not in line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                # One record a call ("turn"); "session" ones are running totals.
                if d.get('type') == 'usage.record' and d.get('usageScope') == 'turn' and d.get('time'):
                    points.append((d['time'] / 1000, d.get('model'), d.get('usage') or {}))
        points.sort(key=lambda p: p[0])
        for run in split_runs(points):
            if run[-1][0] < since:
                continue
            kinds = {'input_tokens': 0, 'cache_read_tokens': 0, 'cache_write_tokens': 0, 'output_tokens': 0}
            cost, models = 0.0, {}
            for _, model, u in run:
                kinds['input_tokens'] += u.get('inputOther', 0)
                kinds['cache_read_tokens'] += u.get('inputCacheRead', 0)
                kinds['cache_write_tokens'] += u.get('inputCacheCreation', 0)
                kinds['output_tokens'] += u.get('output', 0)
                models[model] = models.get(model, 0) + 1
                c = kimi_cost(model, u)
                cost = None if c is None or cost is None else cost + c
            out.append({'agent': item['agent'], 'funnel_id': item['funnel_id'], 'app': 'kimi',
                        'run_key': f'{pathlib.Path(conv).name}:{int(run[0][0])}', 'model': max(models, key=models.get),
                        'started_at': iso(run[0][0]), 'ended_at': iso(run[-1][0]), **totals(kinds),
                        'cost_usd': round(cost, 4) if cost is not None else None})
    return out


KIMI_CONFIG = APP_DATA / 'kimi-desktop' / 'daimon-share' / 'daimon' / 'config.json'


def kimi_window_cost(since, until):
    """What every Kimi Work conversation here cost at API prices between two moments: the plan's
    limit counts them all, not only Goalcraft's agents."""
    total = 0.0
    for f in glob.glob(str(KIMI_SESSIONS / '*' / 'conv-*' / 'agents' / '*' / 'wire.jsonl')):
        if os.path.getmtime(f) < since:
            continue
        for line in open(f, encoding='utf-8', errors='replace'):
            if '"usage.record"' not in line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            if d.get('usageScope') == 'turn' and since < (d.get('time') or 0) / 1000 <= until:
                total += kimi_cost(d.get('model'), d.get('usage') or {}) or 0.0
    return total


def month_before(t):
    """The same moment a calendar month earlier (Kimi's quota resets monthly)."""
    g = time.gmtime(t)
    y, m = (g.tm_year, g.tm_mon - 1) if g.tm_mon > 1 else (g.tm_year - 1, 12)
    import calendar
    day = min(g.tm_mday, calendar.monthrange(y, m)[1])
    return calendar.timegm((y, m, day, g.tm_hour, g.tm_min, g.tm_sec))


def report_kimi_limit(key, show=False):
    """Read how much of the Kimi plan's quota is used (Kimi Code's, as the app's Work counts it) and send
    it to Goalcraft, with what Work cost here since the quota's month began. Its sign-in is the app's
    own (its config on this Mac), read here and sent only to Kimi."""
    try:
        c = json.loads(KIMI_CONFIG.read_text(encoding='utf-8'))['credentials']['kimiCode']
    except Exception:
        return False  # no Kimi app here, or not signed in to Work: nothing to read
    req = urllib.request.Request(c.get('baseUrl', 'https://api.kimi.com/coding/v1').rstrip('/') + '/usages',
                                 headers={'Authorization': f'Bearer {c["apiKey"]}', 'User-Agent': AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            d = json.load(r)
            q = d.get('totalQuota') or {}
    except Exception as e:
        log(f'limit: could not read Kimi: {e}')
        return False
    try:
        limit, used = float(q['limit']), float(q['used'])
    except Exception:
        return False
    resets = when(q.get('resetTime') or '')
    if not limit or resets is None:
        return False
    now = time.time()
    percent = round(used / limit * 100, 2)
    window = kimi_window_cost(month_before(resets), now)
    # The membership the plan is ("LEVEL_BASIC": Basic).
    level = str((((d.get('user') or {}).get('membership') or {}).get('level')) or '').removeprefix('LEVEL_').title() or None
    row = {'app': 'kimi', 'at': iso(now), 'week_percent': percent, 'week_resets_at': q['resetTime'], 'window_cost_usd': round(window, 4), 'plan': level}
    if show:
        print(f'Kimi: {percent}% of the month used (resets {q["resetTime"]}), Work here cost ≈${window:.2f} since it began')
    req = urllib.request.Request(ENDPOINT, data=json.dumps({'limits': [row]}).encode(), method='POST', headers={
        'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            json.load(r)
    except Exception as e:
        log(f'limit: could not send Kimi: {e}')
        return False
    return True


def report_codex_limit(key, show=False):
    """Send Codex's weekly (or monthly) limit as Codex last logged it, so the dashboard can list it with
    the others. Its newest note of the limits is what holds now (the plan may have changed: a month's
    limit then, a week's and 5 hours' now); of those, the one of a day or longer (the week's before the
    month's). It goes with the time Codex noted it, so another computer's newer note isn't overwritten."""
    files = sorted(glob.glob(str(CODEX_SESSIONS / '*' / '*' / '*' / 'rollout-*.jsonl')), key=os.path.getmtime, reverse=True)[:5]
    latest = None
    for f in files:
        for line in open(f, encoding='utf-8', errors='replace'):
            if '"rate_limits"' not in line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            rl = (d.get('payload') or {}).get('rate_limits') or {}
            long = [w for w in (rl.get('primary') or {}, rl.get('secondary') or {})
                    if w.get('used_percent') is not None and w.get('resets_at') and (w.get('window_minutes') or 0) >= 1440]
            at = when(d.get('timestamp') or '') or 0
            if long and (not latest or at > latest[0]):
                latest = (at, min(long, key=lambda w: w['window_minutes']), rl.get('plan_type'))
    if not latest or latest[1]['resets_at'] < time.time():
        return False  # nothing logged, or the limit has reset since: nothing true to send
    p = latest[1]
    row = {'app': 'codex', 'at': iso(latest[0]), 'week_percent': round(float(p['used_percent']), 2), 'week_resets_at': iso(p['resets_at']),
           'plan': str(latest[2]).title() if latest[2] else None}  # the ChatGPT plan: Plus, Pro
    if show:
        print(f'Codex: {row["week_percent"]}% of the week used (resets {row["week_resets_at"]})')
    req = urllib.request.Request(ENDPOINT, data=json.dumps({'limits': [row]}).encode(), method='POST', headers={
        'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            json.load(r)
    except Exception as e:
        log(f'limit: could not send Codex: {e}')
        return False
    return True


def forget_gone(agents):
    """An agent taken off the dashboard (or silent for a week) is no longer woken again, and its warnings go."""
    names = {item['agent'] for item in agents}
    for session, r in list(retry.items()):
        if r['item']['agent'] not in names:
            retry.pop(session, None)
    gone = [k for k, v in list(problems.items()) if v.get('agent') and v['agent'] not in names]
    for k in gone:
        problems.pop(k, None)
    if gone:
        send_problems()


def report_usage(key, show=False):
    """Read the local agents' token use and send it to Goalcraft. Returns how many runs were sent."""
    req = urllib.request.Request(ENDPOINT + '?agents=1', headers={'Authorization': f'Bearer {key}', **OURS})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            agents = json.load(r).get('agents', [])
    except Exception as e:
        log(f'usage: could not list agents: {e}')
        return 0
    forget_gone(agents)
    sessions = app_sessions()
    grok = grok_read() if any(item['app'] == 'grok' for item in agents) else None
    rows = []
    for item in agents:
        try:
            rows += (claude_usage(item, sessions) if item['app'] == 'claude' else codex_usage(item) if item['app'] == 'codex'
                     else antigravity_usage(item) if item['app'] == 'antigravity' else grok_usage(item, grok) if item['app'] == 'grok' else kimi_usage(item) if item['app'] == 'kimi' else [])
        except Exception as e:
            log(f'usage: {item["agent"]} in {item["funnel_id"]}: {e}')
    rows += launched_usage()  # the orchestrator's starts run here, whatever chat their agents name
    # A run read twice (by its agent's chat and as a start run here) goes once: the database takes a row once a batch.
    rows = list({(r['funnel_id'], r['agent'], r['run_key']): r for r in rows}.values())
    if show:
        for r in rows:
            cost = f' ≈${r["cost_usd"]:.2f}' if r.get('cost_usd') is not None else ''
            limit = f' limit {r["limit_percent"]}% (+{r["limit_used"]})' if r.get('limit_percent') is not None else ''
            limit = limit or (f' {r["limit_used"]}% of the limit' if r.get('limit_used') is not None else '')
            print(f'{r["funnel_id"]:>14} {r["agent"]:<18} {r["started_at"]} {r["tokens"] / 1e6:7.2f}M tokens{cost}{limit}')
    saved = 0
    # The first batch replaces what was sent before for the same days, so runs read differently
    # this time (say, split at another pause) are not counted twice. Grok Bot's use is the same account
    # read from every computer, each splitting it at its own readings: what another computer sent of it
    # goes too, so it's counted once (as the computer that sent last split it).
    since = iso(time.time() - USAGE_DAYS * 86400)
    rows = [r for r in rows if r['ended_at'] >= since]
    first = {'replace_from': since, **({'replace_apps': ['grok']} if grok else {})}
    for i in range(0, len(rows), 400):
        body = json.dumps({'usage': rows[i:i + 400], **(first if i == 0 else {})}).encode()
        req = urllib.request.Request(ENDPOINT, data=body, method='POST', headers={
            'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                saved += json.load(r).get('saved', 0)
        except Exception as e:
            log(f'usage: could not send: {e}')
    return saved


def try_again(now):
    """Wake again the Codex threads the ChatGPT app kept open. Goalcraft lists an agent once for each
    thing it is woken for, so the script remembers these itself. It stops when the thread has moved on
    since (the agent ran in the app, where it reads its news), and after a day; the warning goes then."""
    for session, r in list(retry.items()):
        if session in running or r['at'] > now:
            continue
        item = r['item']
        found = glob.glob(str(CODEX_SESSIONS / '*' / '*' / '*' / f'rollout-*{session}.jsonl'))
        moved = bool(found) and os.path.getmtime(found[0]) > r['failed']
        if not found or moved or now - r['first'] > PROBLEM_HOURS['wake_failed'] * 3600:
            retry.pop(session, None)
            log(f'{who_of(item)} ' + ('has run in the ChatGPT app since' if moved else 'has no Codex thread here any more' if not found
                                      else 'could not be woken for a day') + ': not woken again')
            problem('wake_failed', agent=item['agent'])  # a thread gone is its own trouble, reported when next woken
            continue
        r['at'] = now + RETRY_EVERY
        made, _, _ = codex_command(item)
        if made:
            start_run(item, *made)


def check(key):
    """Ask Goalcraft whom to wake, take (claim) those whose conversation is on this computer, and wake
    them. The others are left for the script on the computer they work on."""
    send_problems()  # what has faded since goes
    req = urllib.request.Request(ENDPOINT + '?claim=1', headers={'Authorization': f'Bearer {key}', **OURS})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            got = json.load(r)
    except urllib.error.HTTPError as e:
        log(f'check failed: HTTP {e.code} {e.read()[:200]!r}')
        return e.code
    except Exception as e:  # offline, timeout: try again next time
        log(f'check failed: {e}')
        return None
    update(got.get('script'))
    # Stopped from the board: nothing else until it is started there again (it still updates itself).
    global stopped
    if bool(got.get('stopped')) != stopped:
        stopped = bool(got.get('stopped'))
        log('stopped from the board: waking and reading nothing until it is started there again' if stopped
            else 'started again from the board')
    if stopped:
        return 200
    if got.get('claude_key'):  # Get key on the board
        threading.Thread(target=key_from_board, args=(key,), daemon=True).start()
    take_launches(key, got.get('launches'))  # the orchestrator's starts for this computer
    now, ready = time.time(), []
    try_again(now)
    for item in got.get('wake', []):
        retry.pop(item.get('session'), None)  # woken anew for this, with whatever is new
        seen = f'{item["funnel_id"]}|{item["agent"]}|{",".join(item["reasons"])}'
        if passed.get(seen, 0) > now - PASS_FOR:
            continue
        job, why, here = prepare(item)
        if job:
            ready.append((item, job))
        elif why:
            passed[seen] = now
            if here:
                log(f'skip {who_of(item)}: {why}')
                code = ('claude_missing' if why.startswith('claude command') else 'codex_missing' if why.startswith('codex command')
                        else 'antigravity_off' if why.startswith('Antigravity is not') else 'cant_wake')
                problem(code, 'error' if code.endswith('_missing') else 'warning', None if code.endswith('_missing') else item['agent'],
                        why if code == 'cant_wake' else None)
    if not ready:
        return 200
    body = json.dumps({'claim': [{'funnel_id': i['funnel_id'], 'agent': i['agent'], 'marks': i.get('marks')} for i, _ in ready]}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, method='POST', headers={'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            claimed = json.load(r).get('claimed', [])
    except Exception as e:
        log(f'claim failed: {e}')
        return None
    for (item, job), ok in zip(ready, claimed):
        if ok:
            problem('claude_missing' if item['app'] == 'claude' else 'codex_missing' if item['app'] == 'codex' else 'antigravity_off')
            problem('cant_wake', agent=item['agent'])
            job()
    return 200


# The orchestrator: Goalcraft starts a funnel's roles itself (see supabase/functions/wake/orchestrator.ts).
# With every check it may hand this computer starts it can do: a role, an app (Claude, Codex, Google
# Antigravity, Grok Bot), its model and effort, and the note to start with. The script takes one (claim),
# so no other computer starts it too, starts the app with that note in a new conversation, and says when
# the app is done; the agent itself tells Goalcraft when its run begins and ends.
CLAUDE_MODELS = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']
launching = set()  # starts being run here now
AG_MODELS = DIR / 'antigravity-models.json'  # Antigravity's models as it last listed them
LAUNCHES = DIR / 'launches.json'  # the starts run here: whose, on which app, its conversation (for their token use)
launches_lock = threading.Lock()


def remember_launch(rec):
    """Note a start run here, so its token use is read and sent for its role, whatever chat its agent
    names. Kept as long as runs are (re)sent."""
    with launches_lock:
        try:
            have = json.loads(LAUNCHES.read_text(encoding='utf-8'))
        except Exception:
            have = []
        since = time.time() - (USAGE_DAYS + 1) * 86400
        have = [r for r in have if r.get('at', 0) >= since and r.get('launch') != rec['launch']] + [{**rec, 'at': time.time()}]
        LAUNCHES.write_text(json.dumps(have), encoding='utf-8')


def launched_usage():
    """The token use of the starts run here: a Claude session by the id it was started with, a Codex
    thread by the id it printed, an Antigravity agent's conversations (found by its own calls)."""
    try:
        have = json.loads(LAUNCHES.read_text(encoding='utf-8'))
    except Exception:
        return []
    since, rows, roles = time.time() - USAGE_DAYS * 86400, [], set()
    for r in have:
        item = {'agent': r['agent'], 'funnel_id': r['funnel_id']}
        try:
            if r['app'] == 'claude' and r.get('session'):
                rows += claude_file_runs(item, r['session'], since)
            elif r['app'] == 'codex' and r.get('session'):
                rows += codex_usage({**item, 'app': 'codex', 'session': r['session']})
            elif r['app'] == 'antigravity' and (r['agent'], r['funnel_id']) not in roles:
                roles.add((r['agent'], r['funnel_id']))
                rows += antigravity_usage({**item, 'app': 'antigravity', 'session': None})
        except Exception as e:
            log(f'usage: start of {r["agent"]} in {r["funnel_id"]}: {e}')
    return rows


def inventory():
    """What this computer can run for the orchestrator: each app there and its models."""
    inv = {}
    if find_claude():
        inv['claude'] = {'models': CLAUDE_MODELS, **claude_key_state()}
    if find('codex'):
        try:
            cache = json.loads((HOME / '.codex' / 'models_cache.json').read_text(encoding='utf-8'))
            models = [m.get('slug') for m in (cache.get('models') or []) if m.get('slug') and 'review' not in m.get('slug')]
        except Exception:
            models = []
        inv['codex'] = {'models': models}
    if agentapi_command():
        server = antigravity_server()
        # Its models as it last listed them, while it's closed too, so a role's Launch can offer them.
        models = antigravity_models(server) if server else []
        try:
            if models:
                AG_MODELS.write_text(json.dumps(models), encoding='utf-8')
            else:
                models = json.loads(AG_MODELS.read_text(encoding='utf-8'))
        except Exception:
            pass
        inv['antigravity'] = {'running': bool(server), 'models': models}
    token = grok_token()
    if token:
        inv['grok'] = {'signed_in': True, 'bots': grok_bots(token)}
    return inv


def grok_bots(token):
    """The person's Grok Bot bots, by id and name, to pick one by its name in a role's Launch."""
    try:
        r = grok_call(token, 'ListGrokBotAgents', {}, api='https://api2.cursor.sh/aiserver.v1.GrokBotService/')
    except Exception:
        return []
    return [{'id': a['agentId'], 'name': str(a.get('name') or '')[:64]} for a in r.get('agents') or []
            if a.get('agentId') and a.get('viewerIsOwner') is not False]


def antigravity_models(server, leaving=False):
    """The models Antigravity offers here, by the ids its agentapi takes (with their labels). Without
    leaving, not those it says are leaving soon ("Leaving on Nov 30", "will be removed"), nor an orchestrator
    on one of them ("Orchestrator (Argon)"): a role's Launch doesn't offer them; a run on one still starts."""
    import ssl
    ctx = ssl.create_default_context()
    ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
    for url in server['urls']:
        req = urllib.request.Request(f'{url}/exa.language_server_pb.LanguageServerService/GetCascadeModelConfigData',
                                     data=b'{}', method='POST', headers={'Content-Type': 'application/json', 'Connect-Protocol-Version': '1',
                                                                         'X-Codeium-Csrf-Token': server['token']})
        try:
            with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
                d = json.load(r)
        except Exception:
            continue
        out, gone = [], set()
        for c in d.get('clientModelConfigs') or []:
            m = c.get('modelOrAlias') or {}
            ident = m.get('model') or m.get('alias')
            label = c.get('label') or ident
            said = f'{c.get("tagTitle") or ""} {c.get("tagDescription") or ""}'.lower()
            if ident and not c.get('disabled'):
                if not leaving and re.search(r'leaving|will be removed|removed from', said):
                    gone.add(re.sub(r'\s*\(.*\)$', '', label).split()[-1].lower())  # "Gemini 4 Argon (High)": argon
                    continue
                # model_id: the name agentapi takes ("claude-opus-5-5-medium"); its --model doesn't know the
                # enum (MODEL_PLACEHOLDER_M401) and ran every such start on its default, a Gemini model.
                out.append({'id': ident, 'label': label, 'model_id': c.get('modelId')})
        # An orchestrator on a model that is leaving goes with it.
        orch = lambda x: re.fullmatch(r'orchestrator \((\w+)\)', x['label'].lower())
        return [x for x in out if not (orch(x) and orch(x).group(1) in gone)]
    return []


def agentapi_env(hub):
    """What agentapi needs to reach the app's server: its http port (gRPC) and the app's own token, as the
    app's Automations get them."""
    return {**os.environ, 'ANTIGRAVITY_LS_ADDRESS': f'127.0.0.1:{hub["http"]}', 'ANTIGRAVITY_CSRF_TOKEN': hub['token']}


def agentapi_command():
    """Antigravity's own command for a new conversation (`agentapi`, which its Automations run), as a
    list to start: on Windows the language server it calls, not the .bat (cmd.exe would mangle the note)."""
    bat = HOME / '.gemini' / 'antigravity' / 'bin' / ('agentapi.bat' if WINDOWS else 'agentapi')
    if not bat.exists():
        return None
    if not WINDOWS:
        return [str(bat)]
    m = re.search(r'"([^"]*language_server[^"]*\.exe)"\s+agentapi', bat.read_text(encoding='utf-8', errors='replace'))
    return [m.group(1), 'agentapi'] if m and os.path.exists(m.group(1)) else None


def send_inventory(key):
    body = json.dumps({'inventory': inventory()}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, method='POST', headers={'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=20):
            pass
    except Exception as e:
        log(f'inventory: could not send: {e}')


def launch_post(key, body):
    req = urllib.request.Request(ENDPOINT, data=json.dumps(body).encode(), method='POST',
                                 headers={'Authorization': f'Bearer {key}', **OURS, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', re.I)


def claude_resume(l):
    """The Claude Code session and folder a start goes on in (an answer: its question's conversation; a
    message: the agent's own), when it is on this computer: its link is the app's (local_<id>) or the
    resume one (resume?session=<id>). None: a new conversation."""
    m = UUID.search(l.get('resume') or '')
    if not m:
        return None
    s = app_session(f'local_{m.group(0)}')
    cli = (s or {}).get('cliSessionId') or m.group(0)
    if not glob.glob(str(PROJECTS / '*' / f'{cli}.jsonl')):
        return None
    cwd = s.get('cwd') if s and s.get('cwd') and os.path.isdir(s['cwd']) else str(HOME)
    return cli, cwd


def codex_resume(l):
    """The Codex thread a start goes on in, when it is on this computer; None: a new one."""
    m = UUID.search(l.get('resume') or '')
    if not m or not glob.glob(str(CODEX_SESSIONS / '*' / '*' / '*' / f'rollout-*{m.group(0)}.jsonl')):
        return None
    return m.group(0)


def codex_name(codex, thread, name):
    """Name a Codex thread as the role is on the board, as Claude's and Antigravity's conversations are: by
    the Codex app-server's own thread/name/set (what /rename does), which keeps the name where the app reads
    it. Its answer is awaited: on end of input the server stops before answering. Returns why not, or None."""
    import queue
    p = subprocess.Popen([codex, 'app-server'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         encoding='utf-8', errors='replace', creationflags=NO_WINDOW)
    lines = queue.Queue()
    threading.Thread(target=lambda: [lines.put(x) for x in p.stdout], daemon=True).start()

    def ask(i, method, params):
        p.stdin.write(json.dumps({'id': i, 'method': method, 'params': params}) + '\n')
        p.stdin.flush()
        until = time.time() + 30
        while time.time() < until:
            try:
                m = json.loads(lines.get(timeout=max(0.1, until - time.time())))
            except (queue.Empty, ValueError):
                continue
            if m.get('id') == i:
                return m.get('error')
        return 'no answer'
    try:
        err = ask(1, 'initialize', {'clientInfo': {'name': 'goalcraft-wake', 'version': VERSION}})
        if err:
            return str(err)
        p.stdin.write(json.dumps({'method': 'initialized'}) + '\n')
        err = ask(2, 'thread/name/set', {'threadId': thread, 'name': name})
        return str(err) if err else None
    except Exception as e:
        return repr(e)
    finally:
        try:
            p.kill()
        except Exception:
            pass


def resume_target(l):
    """The conversation on this computer a start goes on in (its link: l['resume'], the one the start
    is for), by its app: a Claude session (its id and folder), a Codex thread, an Antigravity conversation
    (its id), the role's Grok Bot bot (its one conversation, reached from any computer). None: a new one."""
    if not l.get('resume'):
        return None
    if l['app'] == 'claude':
        return claude_resume(l)
    if l['app'] == 'codex':
        return codex_resume(l)
    if l['app'] == 'antigravity':
        m = re.fullmatch(r'antigravity://([0-9a-f-]{36})', l['resume'], re.I)
        return m.group(1) if m and (ANTIGRAVITY / f'{m.group(1)}.db').exists() else None
    if l['app'] == 'grok':
        return l['bot_id'] if l.get('bot_id') and l['bot_id'] in l['resume'] else None
    return None


def launch_command(l):
    """The command that starts a role's run: in the conversation it goes on in (l['resumed']), else in a
    new one of its app; or None and why not."""
    note, model, effort, full = l['prompt'], l.get('model'), l.get('effort'), l.get('full_access', True)
    if l['app'] == 'claude':
        claude = find_claude()
        if not claude:
            return None, 'claude command not found'
        if not claude_runs():
            problem('claude_signed_out', 'error')
            return None, 'Claude Code is signed out on this computer: ' + ('with its key alone the claude.ai connectors (Goalcraft…) don\'t load' if claude_key() else 'claude auth login')
        # --chrome: Claude in Chrome, which a run from the command line has only when asked for (roles that
        # apply, answer on hh.ru or send mail through the person's Chrome need it).
        cmd = [claude, '-p', '--chrome'] + (['--resume', l['session']] if l.get('resumed') else ['--session-id', l['session']])
        cmd += ['--model', model] if model else []
        cmd += ['--effort', effort] if effort else []
        cmd += ['--permission-mode', 'bypassPermissions'] if full else ['--allowedTools', *GOALCRAFT_TOOLS]
        # Its name in the Claude app (the role's name on the board, as every app's new conversation is named:
        # Codex's after its run, codex_name): without one the app names it by its folder.
        cmd += ['--name', l['title']] if l.get('title') and not l.get('resumed') and '--name' in claude_help(claude) else []
        return (cmd + ['--', note], claude_env()), None
    if l['app'] == 'codex':
        codex = find('codex')
        if not codex:
            return None, 'codex command not found'
        thread = l.get('found')
        cmd = [codex, 'exec'] + (['resume'] if thread else []) + ['--skip-git-repo-check']
        cmd += ['-m', model] if model else []
        cmd += ['-c', f'model_reasoning_effort="{effort}"'] if effort else []
        cmd += ['--dangerously-bypass-approvals-and-sandbox'] if full else []
        return cmd + ([thread] if thread else []) + [note], None
    if l['app'] == 'antigravity':
        api = agentapi_command()
        if not api:
            return None, 'Antigravity is not installed here'
        hub = antigravity_hub()
        if not hub or not hub.get('http'):
            return None, 'Antigravity is not running (or older than 2.34)'
        env = agentapi_env(hub)  # the grants are what it may do without asking (all of it with full access)
        if full:
            env['ANTIGRAVITY_PERM_GRANTS'] = json.dumps(['command(*)', 'read_file(*)', 'write_file(*)', 'mcp(*)'])
        # The model by its label ("Claude Opus 5.5 (Medium)": the effort is part of it), as agentapi names it
        # ("claude-opus-5-5-medium"). Until 2026-11-30.2 it was given the app's enum (MODEL_PLACEHOLDER_M401),
        # which agentapi doesn't know: it ran each start on its default, a Gemini model, whatever was set.
        ident = next((m.get('model_id') or m['id'] for m in antigravity_models(hub, leaving=True)
                      if model in (m['label'], m['id'], m.get('model_id'))), None) if model else None
        # In the conversation it goes on in: the note into it (with the model it has).
        if l.get('resumed'):
            return (api + ['send-message', l['found'], note], env), None
        if model and not ident:
            return None, f'Antigravity has no model "{model}" here'
        return (api + ['new-conversation'] + ([f'--model={ident}'] if ident else []) + [f'--title={l.get("title") or "Goalcraft: " + l["agent"]}', note], env), None
    return None, f'unknown app {l["app"]}'


def claude_app_session(l):
    """The link that opens a Claude run started here from the command line in the Claude app: the app's
    own resume link (claude://resume?session=<its session>) brings the session into the app and opens it,
    with no restart. Only the first open imports it; after that it is the app's conversation
    local_<session>, and the board puts that link in its place once it has opened this one."""
    return f'claude://resume?session={l["session"]}'


def last_words(text):
    """What an agent said at the end of its run (claude -p and codex exec print its last message): its first
    lines, without Markdown's marks, for the run's line in the person's list of runs."""
    lines = [re.sub(r'\*\*|__|`|^#+\s*|^[-*]\s+', '', x).strip() for x in (text or '').strip().splitlines()]
    lines = [x for x in lines if x]
    said = '\n'.join(lines[:3])
    return (said[:297] + '...') if len(said) > 300 else said or None


AG_WATCH_EVERY = 60          # seconds between looks at a conversation a start opened
AG_WATCH_FOR = 30 * 60       # how long after the start


def antigravity_watch(key, lid, cascade):
    """Tell Goalcraft, while the Antigravity conversation a start opened works (a new step in it: its
    database changes), that it does (launch_alive): its agent may read its notes for ten minutes before it
    calls set_agent_state(work), and until then the start looks like one that never began, which Goalcraft
    gives to another executor (apply in job-search, 6.12.2026: two runs applied for the same job)."""
    files = [ANTIGRAVITY / f'{cascade}.db', ANTIGRAVITY / f'{cascade}.db-wal']

    def moved():
        return max((f.stat().st_mtime for f in files if f.exists()), default=0)

    def go():
        until, seen = time.time() + AG_WATCH_FOR, moved()
        while time.time() < until:
            time.sleep(AG_WATCH_EVERY)
            now = moved()
            if now > seen:
                seen = now
                try:
                    launch_post(key, {'launch_alive': lid})
                except Exception as e:
                    log(f'launch {lid}: could not say its conversation works: {e}')
    threading.Thread(target=go, daemon=True).start()


APP_WATCH_EVERY = 20         # seconds between looks at the chat a start was handed to in the Claude app
APP_TAKE_FOR = 11 * 60       # its agent didn't answer the note this long: Goalcraft ends the start as not begun
APP_QUIET = 10 * 60          # its chat still this long after its agent began: the run is over
APP_WATCH_FOR = 6 * 3600     # how long after the start at most


def listen_pid(box):
    """The pid of the wait whose note file this is, if one waits."""
    try:
        return json.loads(box.with_suffix('.json').read_text(encoding='utf-8')).get('pid')
    except Exception:
        return None


def app_chat_watch(key, lid, session, box, waiting, who):
    """Tell Goalcraft how a start handed to an agent's wait in its chat in the Claude app goes, by that chat's
    log (~/.claude/projects/*/<session>.jsonl), not by what its agent says: begun when the agent answers the
    note there (launch_ran), at work while the log moves (launch_alive), done when it has started its wait
    again (the note's last step) and the chat is still, or when the chat has been still 10 minutes. What it
    says before the note comes in (a task notification in the log) is not the run: the chat may be busy. A Claude
    agent that goes on in a long chat there did the note's work but often not its set_agent_state(work): the
    job-search supervisor, 14.12.2026, 21 of 62 starts ended as not begun, each holding the next one back 10
    minutes, and its runs missing from its card. One its agent never answers is left to Goalcraft (not begun)."""
    files = glob.glob(str(PROJECTS / '*' / f'{session}.jsonl'))
    if not files:
        log(f'launch {who}: its chat log {session}.jsonl is not here: Goalcraft hears of the run from its agent only')
        return
    f = files[0]

    def post(body, what):
        try:
            launch_post(key, body)
        except Exception as e:
            log(f'launch {who}: could not say {what}: {e}')

    def go():
        handed = time.time()
        try:
            pos = os.path.getsize(f)
        except OSError:
            return
        began = said = None
        noticed = False
        moved = alive = handed
        while time.time() - handed < APP_WATCH_FOR:
            time.sleep(APP_WATCH_EVERY)
            try:
                with open(f, 'rb') as fh:
                    fh.seek(pos)
                    data = fh.read()
            except OSError:
                continue
            cut = data.rfind(b'\n') + 1
            pos += cut
            now = time.time()
            for line in data[:cut].decode('utf-8', 'ignore').splitlines():
                moved = now
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                t = when(d.get('timestamp') or '')
                # The note comes into the chat as the wait's end (a task notification); what the agent says
                # after it is this run (before it, the chat may be busy with something else).
                if d.get('type') == 'user' and t is not None and t >= handed - 5 and '<task-notification>' in line:
                    noticed = True
                if d.get('type') != 'assistant' or not isinstance(d.get('message'), dict) or not noticed:
                    continue
                if began is None and t is not None and t >= handed - 5:
                    began = t
                    post({'launch_ran': lid, 'began': iso(t)}, 'its agent took it up')
                    log(f'launch {who}: its agent took it up in its chat')
                content = d['message'].get('content')
                text = ' '.join(c.get('text', '') for c in content if isinstance(c, dict) and c.get('type') == 'text') if isinstance(content, list) else ''
                if text.strip():
                    said = ' '.join(text.split())[:300]
            if began is None:
                if now - handed > APP_TAKE_FOR:
                    log(f'launch {who}: its agent did not answer the note in its chat')
                    return
                continue
            if moved == now and now - alive >= 60:
                alive = now
                post({'launch_alive': lid, 'working': True}, 'its chat works')
            again = listen_pid(box)
            if (again and again != waiting and now - moved >= 30) or now - moved >= APP_QUIET:
                post({'launch_done': lid, 'ok': True, 'ran': True, **({'said': said} if said else {})}, 'it done')
                log(f'launch {who}: done in its chat in {(moved - began) / 60:.0f} min'
                    + ('' if again and again != waiting else ' (its chat went still; it did not start its wait again)'))
                return
    threading.Thread(target=go, daemon=True).start()


def run_launch(key, l):
    """Start one role's run (in its own thread: a run takes as long as the agent works)."""
    lid, who = l['launch'], f'{l["agent"]} in {l["funnel_id"]} on {l["app"]}' + (f' ({l["model"]})' if l.get('model') else '')

    def done(ok, note, said=None):
        try:
            launch_post(key, {'launch_done': lid, 'ok': ok, 'note': note, **({'said': said} if said else {})})
        except Exception as e:
            log(f'launch {who}: could not report it done: {e}')

    def go():
        import uuid
        started = time.time()
        try:
            # The conversation it goes on in, when it is here, on every app the same: the short note for an
            # answer, a message or a reply (its guide and instructions are already in it; resume_prompt), the
            # whole note for a start on the schedule or Run now there (new_chat off) and in a new one.
            l['found'] = resume_target(l)
            l['resumed'] = l['found'] is not None
            if l['resumed']:
                l['prompt'] = l.get('resume_prompt') or l['prompt']
            elif l.get('resume'):
                log(f'launch {who}: its conversation {l["resume"]} is not on this computer: a new one, with the whole note')
            if l['app'] == 'claude':
                if l['resumed']:
                    l['session'], l['cwd'] = l['found']
                else:
                    l['session'] = str(uuid.uuid4())
                # The link that opens this run in the Claude app, for its card; the agent sends it: the
                # conversation's own when it goes on in one, so the card keeps opening that one.
                chat = l['resume'] if l.get('resumed') else claude_app_session(l)
                if chat:
                    l['prompt'] += f'\n\nYour chat_url for set_agent_state: {chat}'
                # Claude in Chrome sees every Chrome signed in to the account (this computer's and others'),
                # and with more than one it asks which; a run here has no one to ask. Its owner's choice,
                # once for all runs: the Chrome of the computer the run is on.
                l['prompt'] += ('\n\nChrome: use the Chrome on this computer, where this run is. If Claude in Chrome says'
                                ' several browsers are connected and none is selected, call select_browser with the deviceId'
                                ' of the one list_connected_browsers marks isLocal: true. Your owner chose this for every'
                                ' run Goalcraft starts, so don\'t ask which browser.')
                l['prompt'] += '\n\n' + listen_line(l)
            if l['app'] in ('claude', 'antigravity'):
                remember_launch({'launch': lid, 'agent': l['agent'], 'funnel_id': l['funnel_id'], 'app': l['app'], 'session': l.get('session')})
            # An agent that waits in its own chat in the Claude app (listen) gets the note there, so the app
            # shows the run as it goes; as on Antigravity, the agent itself tells Goalcraft how it went.
            box = listener(l) if l['app'] == 'claude' and l['resumed'] else None
            if box:
                waiting = listen_pid(box)
                hand_to_listener(box, l['prompt'])
                log(f'launched {who}: handed to its wait in the Claude app')
                app_chat_watch(key, lid, l['session'], box, waiting, who)
                return
            if l['app'] == 'grok':
                err = grok_send(l.get('bot_id'), l['prompt'])
                log(f'launched {who}{" (went on in its conversation)" if l["resumed"] else ""}' if not err else f'launch {who} failed: {err}')
                if err:
                    done(False, err)
                return
            made, err = launch_command(l)
            if not made:
                log(f'launch {who} failed: {err}')
                done(False, err)
                return
            cmd, env = made if isinstance(made, tuple) else (made, None)
            out = subprocess.run(cmd, cwd=l.get('cwd') or str(HOME), env=env, capture_output=True, encoding='utf-8', errors='replace',
                                 creationflags=NO_WINDOW, timeout=4 * 3600)
            text = (out.stdout.strip() or out.stderr.strip())
            last = (text.splitlines() or [''])[-1][:200]
            if l['app'] == 'antigravity' and not out.returncode and not l.get('resumed'):
                # The conversation agentapi opened ({"response": {"newConversation": {"conversationId": …}}}):
                # Goalcraft keeps it as the run's chat, so an answer or a message goes on in it later.
                m = re.search(r'"conversationId"\s*:\s*"([0-9a-f-]{36})"', out.stdout)
                if m:
                    try:
                        launch_post(key, {'launch_chat': lid, 'chat_url': f'antigravity://{m.group(1)}'})
                    except Exception as e:
                        log(f'launch {who}: could not send its conversation: {e}')
                    antigravity_watch(key, lid, m.group(1))
            if l['app'] == 'codex':  # its thread, as codex exec prints it: "session id: <uuid>"
                m = re.search(r'session id:\s*([0-9a-f-]{36})', out.stdout + out.stderr)
                if m:
                    remember_launch({'launch': lid, 'agent': l['agent'], 'funnel_id': l['funnel_id'], 'app': 'codex', 'session': m.group(1)})
                    # A new thread is named as the role is (codex exec can't name one when it starts it).
                    if l.get('title') and not l.get('resumed'):
                        why = codex_name(cmd[0], m.group(1), l['title'])
                        if why:
                            log(f'launch {who}: could not name its Codex thread: {why}')
            log(f'launched {who}{" (went on in its conversation)" if l.get("resumed") else ""}: finished in {time.time() - started:.0f}s, exit {out.returncode}: {last}')
            if l['app'] != 'antigravity':  # Antigravity's agentapi returns once the conversation is under way
                done(out.returncode == 0, None if out.returncode == 0 else (out.stderr.strip() or last)[-300:],
                     last_words(out.stdout) if out.returncode == 0 else None)
            elif out.returncode:
                done(False, (out.stderr.strip() or last)[-300:])
        except Exception as e:
            log(f'launch {who}: {e!r}')
            done(False, repr(e)[:300])
        finally:
            launching.discard(lid)
            running.discard(lid)
    launching.add(lid)
    running.add(lid)  # an update waits for it, as for a woken agent
    threading.Thread(target=go, daemon=True).start()
    log(f'launching {who}')


def grok_send(bot, text):
    """A note to a Grok Bot bot, as the person writing to it in the app: it goes on in its one conversation."""
    import uuid
    if not bot:
        return 'no bot given'
    token = grok_token()
    if not token:
        return 'not signed in to Grok Bot here'
    try:
        r = grok_call(token, 'SendGrokBotUserMessage', {'agentId': bot, 'messageId': str(uuid.uuid4()), 'text': text,
                                                       'sentAtMs': str(int(time.time() * 1000)), 'sessionId': ''},
                      api='https://api2.cursor.sh/aiserver.v1.GrokBotService/')
        return None if r.get('dispatched') else f'not dispatched: {json.dumps(r)[:200]}'
    except Exception as e:
        return f'{e}'


def take_launches(key, launches):
    for l in launches or []:
        if l.get('launch') in launching:
            continue
        try:
            ok = launch_post(key, {'launch_claim': l['launch']}).get('claimed')
        except Exception as e:
            log(f'launch claim failed: {e}')
            continue
        if ok:
            run_launch(key, l)


# Updates: Goalcraft says with every check which version is out and its SHA-256. A newer one is
# downloaded from goalcraft.ai and put in place only when its hash is that one, then the script starts
# again (after any agent it is waking has finished). "auto_update": false in wake.json turns it off.
UPDATE_RETRY = 5 * 60
update_tried = {}  # version → when: a download that failed or didn't match is tried again 5 minutes later
restart_pending = False


def update(script):
    global restart_pending
    try:
        if restart_pending or not isinstance(script, dict) or json.loads(CONFIG.read_text(encoding='utf-8')).get('auto_update') is False:
            return
    except Exception:
        return
    latest, want = str(script.get('version') or ''), str(script.get('sha256') or '')
    if not latest or latest <= VERSION or len(want) != 64 or update_tried.get(latest, 0) > time.time() - UPDATE_RETRY:
        return
    update_tried[latest] = time.time()
    try:
        # The version in the address: a copy of the old file a cache in between still keeps isn't served instead.
        with urllib.request.urlopen(urllib.request.Request(f'{URL}?v={urllib.parse.quote(latest)}', headers={'User-Agent': AGENT}), timeout=60) as r:
            data = r.read()
    except Exception as e:
        log(f'update to {latest}: could not download it: {e}')
        return
    if hashlib.sha256(data).hexdigest() != want:
        log(f'update to {latest}: the file on goalcraft.ai is not the one Goalcraft announced; kept {VERSION}, trying again in 5 minutes')
        return
    me = pathlib.Path(__file__).resolve()
    new = me.with_name(me.name + '.new')
    new.write_bytes(data)
    os.replace(new, me)
    log(f'updated {VERSION} → {latest}: starting again')
    restart_pending = True


def restart():
    """Start this script again, now its file is the new version (the same process on macOS and Linux)."""
    release_lock()
    if WINDOWS:
        me = pathlib.Path(__file__).resolve()
        if has_task() or add_task(me):
            start_windows(me)  # from the task: see TASK
        else:
            subprocess.Popen([pythonw(), str(me), 'run', '--task'], cwd=str(HOME), creationflags=0x00000008 | 0x00000200 | NO_WINDOW, close_fds=True)
        os._exit(0)
    os.execv(sys.executable, [sys.executable, str(pathlib.Path(__file__).resolve()), 'run'])


lock_file = None


def take_lock(mine=True):
    """One script at a time on a computer: False when another already runs. mine: it is this script's
    from now on (its pid is written down)."""
    global lock_file
    DIR.mkdir(exist_ok=True)
    lock_file = open(LOCK, 'a+')
    try:
        if WINDOWS:
            import msvcrt
            lock_file.seek(0)
            msvcrt.locking(lock_file.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        lock_file.close()
        lock_file = None
        return False
    if mine:
        PIDFILE.write_text(str(os.getpid()))
    return True


def lock_taken():
    """Whether a script here holds the lock (it is let go at once)."""
    if not take_lock(mine=False):
        return True
    release_lock()
    return False


def release_lock():
    global lock_file
    if lock_file:
        lock_file.close()  # closing the file lets the lock go
        lock_file = None


def pythonw():
    """Windows: the Python that runs without a console window."""
    w = pathlib.Path(sys.executable).with_name('pythonw.exe')
    return str(w) if w.exists() else sys.executable


def verify(key):
    """Whether Goalcraft knows the key, without asking whom to wake (that would mark them as woken)."""
    req = urllib.request.Request(ENDPOINT + '?check=1', headers={'Authorization': f'Bearer {key}', **OURS})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return None


def key_or_exit():
    try:
        return json.loads(CONFIG.read_text(encoding='utf-8'))['key']
    except Exception:
        sys.exit('No key yet: ask your agent to set up the Goalcraft wake script (it calls create_wake_key and installs it)')


limit_next = {}  # each plan → when to read its limit next (one not here: now)
limit_reading = False  # a reading under way


def limit_jobs():
    # 'inventory': what this computer can run, for the orchestrator.
    return {'Claude': report_limit, 'inventory': send_inventory, 'Antigravity': report_antigravity_limit,
            'Grok Bot': report_grok_limit, 'Kimi': report_kimi_limit, 'Codex': report_codex_limit}


def limits_due():
    return [name for name in limit_jobs() if time.time() >= limit_next.get(name, 0)]


def limit_job(key, due):
    """One reading of the plans' limits that are due, each on its own time: every 10 minutes. Claude's is
    tried again in 5 when it fails, in 30 after too many requests; the others aren't read sooner for it
    (until 2026-12-21.3 they all were)."""
    global limit_reading
    try:
        for name in due:
            limit_next[name] = time.time() + LIMIT_EVERY
            # Each plan on its own: one that fails (an app's answer changed, say) doesn't stop the others.
            try:
                got = limit_jobs()[name](key)
            except Exception as e:
                log(f'limit: {name}: {e!r}')
                got = False
            if name == 'Claude' and not got:
                limit_next[name] = time.time() + LIMIT_AGAIN
            elif name == 'Claude' and got == 'wait':
                limit_next[name] = time.time() + LIMIT_WAIT
    finally:
        limit_reading = False


BRIDGE = HOME / 'cdp_bridge' / 'bridge.js'  # the CDP bridge, where its owner keeps one (see the README)
BRIDGE_PORT, BRIDGE_EVERY = 9333, 60
bridge_checked = 0


def keep_bridge():
    """Start the CDP bridge when it doesn't answer on its port (it went down, or the computer started):
    looked at when the script starts and every minute, so it is up before an agent asks for Chrome. Started
    apart from this script (on Windows by WMI, outside the task's job), it outlives a restart or an update
    of the script, since a new bridge needs Chrome's "Allow" again."""
    global bridge_checked
    if time.time() - bridge_checked < BRIDGE_EVERY or not BRIDGE.exists():
        return
    bridge_checked = time.time()
    try:
        socket.create_connection(('127.0.0.1', BRIDGE_PORT), timeout=3).close()
        return
    except OSError:
        pass
    node = find('node') or (r'C:\Program Files\nodejs\node.exe' if WINDOWS else None)
    if not node or not os.path.exists(node):
        log('the CDP bridge is down and node was not found to start it')
        return
    try:
        if WINDOWS:
            q = lambda s: s.replace("'", "''")
            ps = ("$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0}; "
                  f"$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{{CommandLine='\"{q(node)}\" \"{q(str(BRIDGE))}\"'; "
                  f"CurrentDirectory='{q(str(BRIDGE.parent))}'; ProcessStartupInformation=$si}}; $r.ReturnValue")
            out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, encoding='utf-8',
                                 errors='replace', creationflags=NO_WINDOW, timeout=60).stdout.strip()
            if out != '0':
                log(f'the CDP bridge is down; starting it failed: {out[-200:]}')
                return
        else:
            subprocess.Popen([node, str(BRIDGE)], cwd=str(BRIDGE.parent), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        log('the CDP bridge was down: started it (Chrome asks once to allow its connection)')
    except Exception as e:
        log(f'the CDP bridge is down; starting it failed: {e!r}')


def run():
    global limit_reading
    key = key_or_exit()
    # Windows: a script started some other way (the Startup folder, an agent, one from before the task)
    # hands over to the task, adding it if it is missing, and leaves.
    if WINDOWS and '--task' not in sys.argv:
        me = pathlib.Path(__file__).resolve()
        if lock_taken():
            print('The wake script already runs on this computer.')
            return
        if has_task() or add_task(me):
            log('handing over to the Task Scheduler task')
            start_windows(me)
            return
    if not take_lock():
        print('The wake script already runs on this computer.')
        return
    log(f'started {VERSION} on {COMPUTER}')
    # Windows: its Startup entry, Goalcraft (set up before 2026-11-23.6, it was named goalcraft-wake).
    if WINDOWS and not STARTUP.exists():
        try:
            startup_entry(pathlib.Path(__file__).resolve())
        except Exception as e:
            log(f'startup entry: {e!r}')
    counted = retried = 0
    while True:
        try:
            keep_bridge()
        except Exception as e:
            log(f'CDP bridge: {e!r}')
        try:
            if restart_pending:
                if not running:
                    restart()
                time.sleep(EVERY)
                continue
            if check(key) == 401:
                log('the key was replaced or removed: stopping. Ask your agent to set up the wake script again (create_wake_key).')
                if WINDOWS:  # the task would start it again every 10 minutes; setting it up again adds the task back
                    subprocess.run(['schtasks', '/Delete', '/TN', TASK, '/F'], capture_output=True, creationflags=NO_WINDOW)
                return
            if stopped:  # stopped from the board: no readings; it asks again in a minute
                time.sleep(STOPPED_EVERY - EVERY)
            elif time.time() - counted > USAGE_EVERY:
                counted = time.time()
                threading.Thread(target=report_usage, args=(key,), daemon=True).start()
            due = [] if stopped or limit_reading else limits_due()
            if due:
                limit_reading = True
                threading.Thread(target=limit_job, args=(key, due), daemon=True).start()
            if not stopped and time.time() - retried > AG_RETRY_EVERY:
                retried = time.time()
                antigravity_retry()
        except Exception as e:  # one bad check doesn't stop the script
            log(f'error: {e!r}')
        time.sleep(EVERY)


def install(key):
    if not key.startswith('gck_'):
        sys.exit('That does not look like a Goalcraft wake key (gck_…): the MCP tool create_wake_key makes one.')
    DIR.mkdir(exist_ok=True)
    try:
        before = json.loads(CONFIG.read_text(encoding='utf-8'))
    except Exception:
        before = {}
    CONFIG.write_text(json.dumps({**before, 'key': key}), encoding='utf-8')
    CONFIG.chmod(0o600)
    me = DIR / 'goalcraft-wake.py'
    if pathlib.Path(__file__).resolve() != me.resolve():
        shutil.copy(__file__, me)
    # Only check the key here: the script started below does the waking, and logs it.
    if verify(key) == 401:
        sys.exit('Goalcraft does not know this key: the MCP tool create_wake_key makes a new one.')
    if WINDOWS:
        install_windows(me)
    elif MAC:
        install_mac(me)
    else:
        print(f'Key saved. Keep `python3 {me} run` running (for example from cron or a service).')
        return
    print(f'Goalcraft wake is on ({COMPUTER}): it checks every 10 seconds, starts again after a restart and updates itself.')
    print(f'Log: {LOG}. To stop it: python3 {me} uninstall')
    if not find('claude') and not find('codex'):
        print('Note: neither `claude` (Claude Code) nor `codex` was found on this computer, so there is nothing to wake yet.')


def install_mac(me):
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key><array><string>{sys.executable}</string><string>{me}</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardErrorPath</key><string>{LOG}</string>
</dict></plist>
''')
    uid = os.getuid()
    subprocess.run(['launchctl', 'bootout', f'gui/{uid}/{LABEL}'], capture_output=True)
    subprocess.run(['launchctl', 'bootstrap', f'gui/{uid}', str(PLIST)], check=True)


def startup_entry(me):
    """Windows: the Startup folder's entry, Goalcraft.vbs, which runs the script with no window. Task
    Manager's Startup apps names it by the file (a shortcut it would name by what it runs: Python); the
    one named goalcraft-wake.vbs before goes."""
    STARTUP_DIR.mkdir(parents=True, exist_ok=True)
    STARTUP.write_text(f'CreateObject("WScript.Shell").Run """{pythonw()}"" ""{me}"" run", 0, False\r\n', encoding='utf-8')
    STARTUP_OLD.unlink(missing_ok=True)


def install_windows(me):
    """Windows: a task in the Task Scheduler runs it at sign-in and every 10 minutes (it stays one script:
    a second one sees the lock and leaves), and the Startup folder starts it at sign-in too, should the
    task be gone. It starts now, from the task."""
    startup_entry(me)
    if not add_task(me):
        print('Could not add the Task Scheduler task: the script starts at sign-in only.')
    stop_windows()
    start_windows(me)


# Windows: the script runs from a Task Scheduler task. A process started by an app installed from the
# Microsoft Store (as the Claude app is, in WindowsApps) belongs to that app: Windows closes it with
# the app, when the app updates or restarts. A script that an agent in the Claude app installed, or that
# restarted itself after an update, died that way. The task's processes belong to no app.
TASK = 'Goalcraft wake'


def add_task(me, at_sign_in=True):
    """Add (or replace) the task: at sign-in and every 10 minutes, with no time limit, also on battery.
    Should Windows not let this user add a sign-in trigger, every 10 minutes only (the Startup folder
    starts it at sign-in)."""
    user = f'{os.environ.get("USERDOMAIN", "")}\\{os.environ.get("USERNAME", "")}'.lstrip('\\')
    x = lambda v: str(v).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
    xml = f'''<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Goalcraft wake: wakes your agents when you answer them on goalcraft.ai</Description></RegistrationInfo>
  <Triggers>
    {f'<LogonTrigger><Enabled>true</Enabled><UserId>{x(user)}</UserId></LogonTrigger>' if at_sign_in else ''}
    <TimeTrigger><Repetition><Interval>PT10M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>{time.strftime("%Y-%m-%dT%H:%M:%S")}</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>{x(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>{x(pythonw())}</Command><Arguments>"{x(me)}" run --task</Arguments><WorkingDirectory>{x(HOME)}</WorkingDirectory></Exec></Actions>
</Task>
'''
    f = DIR / 'task.xml'
    try:
        f.write_text(xml, encoding='utf-16')
        done = subprocess.run(['schtasks', '/Create', '/TN', TASK, '/XML', str(f), '/F'], capture_output=True,
                              text=True, errors='replace', creationflags=NO_WINDOW)
    except Exception as e:
        log(f'task: could not add it: {e}')
        return False
    finally:
        f.unlink(missing_ok=True)
    if done.returncode and at_sign_in:
        return add_task(me, at_sign_in=False)
    if done.returncode:
        log(f'task: could not add it: {(done.stderr or done.stdout).strip()}')
    return done.returncode == 0


def has_task():
    return subprocess.run(['schtasks', '/Query', '/TN', TASK], capture_output=True, creationflags=NO_WINDOW).returncode == 0


def start_windows(me):
    """Start the script from the task, so it belongs to no app; if the task can't start it (none, or its
    Python doesn't come up in 20 seconds), start it from here as before. Returns whether the task did."""
    try:
        before = PIDFILE.stat().st_mtime
    except OSError:
        before = 0
    ran = subprocess.run(['schtasks', '/Run', '/TN', TASK], capture_output=True, creationflags=NO_WINDOW).returncode == 0
    for _ in range(20 if ran else 0):  # the task's script writes its pid once it has the lock
        time.sleep(1)
        try:
            if PIDFILE.stat().st_mtime > before:
                return True
        except OSError:
            pass
    if ran:
        log('task: it did not start the script; starting it directly')
    subprocess.Popen([pythonw(), str(me), 'run', '--task'], cwd=str(HOME), creationflags=0x00000008 | 0x00000200 | NO_WINDOW, close_fds=True)
    return False


def stop_windows():
    """Stop the script running on this Windows computer (the process its pid file names, if it is Python)."""
    try:
        pid = int(PIDFILE.read_text().strip())
    except Exception:
        return
    found = subprocess.run(['tasklist', '/FI', f'PID eq {pid}', '/FO', 'CSV', '/NH'], capture_output=True, text=True,
                           creationflags=NO_WINDOW).stdout.lower()
    if 'python' in found:
        subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True, creationflags=NO_WINDOW)
        time.sleep(1)


def uninstall():
    if MAC:
        subprocess.run(['launchctl', 'bootout', f'gui/{os.getuid()}/{LABEL}'], capture_output=True)
        if PLIST.exists():
            PLIST.unlink()
    elif WINDOWS:
        STARTUP.unlink(missing_ok=True)
        STARTUP_OLD.unlink(missing_ok=True)
        subprocess.run(['schtasks', '/Delete', '/TN', TASK, '/F'], capture_output=True, creationflags=NO_WINDOW)
        stop_windows()
    print('Goalcraft wake is off. The key stays in ~/.goalcraft/wake.json until a new one replaces it.')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'install' and len(sys.argv) == 3:
        install(sys.argv[2].strip())
    elif cmd == 'uninstall':
        uninstall()
    elif cmd == 'run':
        run()
    elif cmd == 'usage':
        print(f'sent {report_usage(key_or_exit(), show=True)} runs to Goalcraft')
    elif cmd == 'version':
        print(VERSION)
    elif cmd == 'listen' and len(sys.argv) == 4:
        listen(sys.argv[2], sys.argv[3])
    elif cmd == 'limit':
        key = key_or_exit()
        ASK_AGAIN = True
        got = report_limit(key, show=True)
        print('Claude: sent' if got is True else f'Claude: {SIGN_IN_HINT}' if got == 'signed out' else 'Claude: failed, see ~/.goalcraft/wake.log')
        print('Antigravity: sent' if report_antigravity_limit(key, show=True) else 'Antigravity: not running or failed')
        print('Grok Bot: sent' if report_grok_limit(key, show=True) else 'Grok Bot: not signed in here or failed')
        print('Kimi: sent' if report_kimi_limit(key, show=True) else 'Kimi: not signed in here or failed')
        print('Codex: sent' if report_codex_limit(key, show=True) else 'Codex: no limit logged here')
    elif cmd == 'claude-login':
        err = claude_login()
        print('Claude Code: signed in' if not err else f'Claude Code: {err}')
        sys.exit(1 if err else 0)
    elif cmd == 'claude-key':
        err = get_claude_key()
        print(f'Claude Code: its year-long key is kept in {CLAUDE_KEY}; it is used once Claude Code\'s sign-in has ended'
              if not err else f'Claude Code: {err}')
        sys.exit(1 if err else 0)
    elif cmd == 'once':
        print('ok' if check(key_or_exit()) == 200 else 'failed: see ~/.goalcraft/wake.log')
        time.sleep(1)
        while running:
            time.sleep(1)
    else:
        print(__doc__)
