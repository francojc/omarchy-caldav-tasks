# Prompt: deploy Radicale on CT 111 (for the Proxmox-host agent)

**Description:** Deploy a Radicale CalDAV server as a Docker Compose stack inside Proxmox LXC container 111 (`core-services`). Expose it on the tailnet at `https://radicale.gerbil-matrix.ts.net/` through the TSDProxy already running there. It replaces Mailbox.org as the backend for Tasks.org on Android and the Omarchy tasks plugin, because Radicale keeps subtask links (`RELATED-TO`) and Mailbox.org drops them.

---

## Prompt

You are working on the Proxmox host. Deploy a Radicale CalDAV/CardDAV server inside LXC container **111** (`core-services`), as a Docker Compose stack, following the conventions the other stacks in that container already use.

### Context

- CT 111 runs several Docker Compose services. All of them reach the tailnet `gerbil-matrix.ts.net` through **TSDProxy** (almeidapaulopt/tsdproxy), which watches Docker labels and issues TLS certificates. Don't install Tailscale, Caddy, nginx, or a Tailscale sidecar for this service.
- Purpose: a private task server. Tasks.org (Android) and a desktop CalDAV client will sync VTODOs to it, including subtasks (`RELATED-TO;RELTYPE=PARENT`). Radicale stores each item as a plain `.ics` file and keeps properties as written.
- Access: tailnet only. Don't publish ports on the host or the LAN, and don't enable Tailscale Funnel.

### Step 1 – Look before changing anything

Run commands inside the container with `pct exec 111 -- …`, or `pct enter 111`.

1. Find where the existing Compose stacks live (e.g. `/opt/*`, `/srv/*`, `~/docker/*`, `/root/stacks/*`). Check `docker compose ls` and `docker ps --format '{{.Names}}\t{{.Labels}}'`.
2. Find the TSDProxy container and its config (`tsdproxy.yaml`). Note:
   - which Docker network(s) the TSDProxy-fronted services share, if any;
   - the TSDProxy version (v1 labels like `tsdproxy.container_port` vs v2/v3 labels like `tsdproxy.port.1`);
   - label conventions in other stacks (naming, `tsdproxy.dash.*`, ephemeral, tags).
3. Check how backups cover CT 111 (`vzdump` jobs in `/etc/pve/jobs.cfg`, or another mechanism) and whether bind-mounted stack folders are included.
4. Make sure no container or tailnet node is already called `radicale`.

Report what you found before Step 2. If the conventions differ from the template below (stack location, network, label version), follow the existing conventions and say what you changed.

### Step 2 – Create the stack

Create a stack folder (e.g. `<stacks-dir>/radicale/`) with this layout:

```
radicale/
├── compose.yaml
├── config/
│   ├── config      # Radicale settings
│   └── users       # htpasswd (bcrypt) – chmod 600
└── data/           # collections (.ics files) – must be backed up
```

`compose.yaml` (based on the image's own compose file, tomsquest/docker-radicale; adjust the network and label syntax to what Step 1 found):

```yaml
services:
  radicale:
    image: tomsquest/docker-radicale:latest   # pin the current 3.x tag after it works
    container_name: radicale
    init: true
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop: [ALL]
    cap_add: [SETUID, SETGID, CHOWN, KILL]
    deploy:
      resources:
        limits:
          memory: 256M
          pids: 50
    healthcheck:
      test: curl -f http://127.0.0.1:5232 || exit 1
      interval: 30s
      retries: 3
    restart: unless-stopped
    # No published ports: reached only through TSDProxy.
    volumes:
      - ./data:/data
      - ./config:/config:ro
    labels:
      tsdproxy.enable: "true"
      tsdproxy.name: "radicale"                 # → https://radicale.gerbil-matrix.ts.net
      tsdproxy.port.1: "443/https:5232/http"
      tsdproxy.identity_headers: "false"        # Radicale does its own Basic auth
      tsdproxy.dash.label: "Radicale"
    # Join the shared proxy network if the other stacks use one:
    # networks: [<proxy-network>]

# networks:
#   <proxy-network>:
#     external: true
```

`config/config`:

```ini
[server]
hosts = 0.0.0.0:5232

[auth]
type = htpasswd
htpasswd_filename = /config/users
htpasswd_encryption = bcrypt
delay = 1

[rights]
type = owner_only

[storage]
filesystem_folder = /data/collections

[web]
type = internal

[logging]
level = warning

[headers]
Content-Security-Policy = default-src 'self'; object-src 'none'
```

`config/users`: **don't pick or store a password yourself.** Create the file empty with `chmod 600`, then give the user the command to run interactively in the stack folder (it prompts for the password, so it never lands in shell history or your transcript):

```sh
docker run --rm -it httpd:2.4-alpine htpasswd -nB jerid > config/users
chmod 600 config/users
```

`data/`: create it. The image runs Radicale as uid/gid 2999, and the `CHOWN` capability lets the entrypoint fix ownership on start. If the other stacks use a different ownership scheme, `chown -R 2999:2999 data` instead.

### Step 3 – Start and verify

1. After the user confirms `config/users` exists: `docker compose up -d`, then `docker compose logs radicale` should show it listening on `0.0.0.0:5232` with no errors.
2. `docker inspect --format '{{.State.Health.Status}}' radicale` should report `healthy`.
3. TSDProxy logs show a proxy created for `radicale`, and a tailnet node `radicale` appears.
4. From CT 111 or any tailnet device: `curl -sI https://radicale.gerbil-matrix.ts.net/` gives a valid TLS certificate and a 200/302 from Radicale.
5. Auth passes through the proxy: `curl -s -o /dev/null -w '%{http_code}\n' -X PROPFIND https://radicale.gerbil-matrix.ts.net/jerid/` returns **401** without credentials. With `-u jerid` (prompts for the password) it should return **207**. If an authenticated request still gets 401, TSDProxy isn't forwarding the `Authorization` header; report that instead of working around it.

### Step 4 – Backups

Make sure `radicale/data/` is covered by CT 111's backups (the `vzdump` job includes CT 111 and the folder isn't on an excluded mount point). If it isn't, propose a change; don't edit backup jobs without confirmation.

### Constraints

- Don't touch other stacks, TSDProxy's config, or Proxmox container settings unless the user confirms.
- Don't publish host ports, enable Funnel, or open firewall rules.
- Never write, print, or store the Radicale password. The user creates it interactively.

### Report back

- Stack path and the final `compose.yaml` (with any changes from the template, and why).
- Network and TSDProxy label version used.
- Results of the Step 3 checks (TLS, 401 without credentials, 207 with credentials).
- Backup coverage of `radicale/data/`.
- The image tag to pin.
