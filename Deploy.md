# Ayakaleaf 接入 Cube ID

## 使用 GHCR 预构建镜像

Linux AMD64 和 ARM64 共用一个索引。Docker 在拉取时自动选择本机架构。本文使用镜像版本 `v0.1.0-rc.16`，对应 [源码提交](https://github.com/adm-cube-infra/Ayakaleaf/commit/4de260fc3b3101c40462485f60f9cc2a1c83f89c)。

跳过两种源码构建方法。保留应用接入、MongoDB、Redis 和 bindings 的配置。在生成的 compose.yaml 中替换 sharelatex 和 git-bridge 的 image 为下表对应的完整摘要引用。必须同时切换两者。本次未构建 TeX Live。

| Compose 服务 | 固定镜像 |
|---|---|
| sharelatex | `ghcr.io/adm-cube-infra/cube-ayakaleaf@sha256:67a70a309698ac470ad4ae5f413198c9f6ecacd078124110c185f71a29ad8e9b` |
| git-bridge | `ghcr.io/adm-cube-infra/cube-git-bridge@sha256:1cb3fcb6cf639a8fd2e520f3961ab7c6c3a519a899d9c96dc54f647f00ff3849` |

在目标 Docker 主机执行。

```sh
set -eu
unset DOCKER_DEFAULT_PLATFORM
image=ghcr.io/adm-cube-infra/cube-ayakaleaf@sha256:67a70a309698ac470ad4ae5f413198c9f6ecacd078124110c185f71a29ad8e9b
docker pull "$image"
test "$(docker image inspect "$image" --format '{{.Os}}/{{.Architecture}}')" = "$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
test "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = 4de260fc3b3101c40462485f60f9cc2a1c83f89c
image=ghcr.io/adm-cube-infra/cube-git-bridge@sha256:1cb3fcb6cf639a8fd2e520f3961ab7c6c3a519a899d9c96dc54f647f00ff3849
docker pull "$image"
test "$(docker image inspect "$image" --format '{{.Os}}/{{.Architecture}}')" = "$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
test "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = 4de260fc3b3101c40462485f60f9cc2a1c83f89c
```

已有站点先备份数据库、数据目录和 Compose 文件，保留旧镜像。检查数据库兼容后再切换，失败时恢复旧 image 引用并用 --no-build --pull never 重建对应服务。参考部署可以使用[切换与回滚工具](https://github.com/adm-cube-infra/Docs/blob/main/deployment/ghcr.md)。

发布者在 [Cube images](https://github.com/adm-cube-infra/Ayakaleaf/actions/workflows/cube-images.yml) 中手动选择 `cube-server-pro`，填写新的版本号。构建成功后从发布摘要取得索引和提交号，验证匿名拉取，再更新本文和 Docs 的 images.lock。普通推送不触发构建。

使用 `cube-server-pro`。仅维护独立站点时阅读 [server-pro](https://github.com/adm-cube-infra/Ayakaleaf/blob/server-pro/Deploy.md)。先完成门户与 SSO 安装。以下支持管理机 M 同机部署或独立 Web 主机 W 部署。选择 W 时，将构建命令中的 M_SSH 指向 W，按 W 的 Docker 架构选择平台。Overleaf 和 Git Bridge 各有独立镜像，不依赖 AI 或 Usage。

构建环境需要代理时，分别检查 Docker 守护进程和运行构建命令的客户端。若 `docker pull` 正常但 BuildKit 获取匿名令牌超时，请核对实际执行 `docker build` 或 `docker compose build` 的终端是否配置了 `HTTPS_PROXY`。通过 SSH 构建时也要检查远端环境。

## 从当前分支构建

两种构建方式任选其一，产出相同名称的本地镜像。首次部署 6.3.4 可选方式一。

默认按执行 Docker 构建的守护进程选择 Linux AMD64 或 ARM64。需要指定目标时，在构建终端执行 `export CUBE_PLATFORM=linux/arm64` 或 `export CUBE_PLATFORM=linux/amd64`。每次构建一个平台，重复使用相同标签将覆盖原镜像标签。切换前保留旧镜像并清除与目标不符的 `DOCKER_DEFAULT_PLATFORM`。

### 方式一，使用固定的上游运行环境

适用于当前 6.3.4 分支。重新编译当前 Git 提交的 Web 前端、模板和 Git Bridge，覆盖 Web、实时服务、CLSI 和初始化脚本。其余服务、系统依赖、生产 Yarn 依赖及 TeX 环境来自下方固定摘要的上游多架构镜像索引。修改了其他服务、生产依赖或上游版本时，改用方式二。

构建机需要 Bash、Git、Python 3、C/C++ 工具链、Node.js 24.22.3 和 Yarn 4.18.0。Node.js 22 可能在预编译 Pug 时因 `index.ts` 中的 `import type` 报错。预留至少 8 GiB 可用内存。若通过 Corepack 安装 Yarn，执行 `corepack enable && corepack install --global yarn@4.18.0`。前端构建机可以与 M 架构不同。Docker 构建和 Maven 打包均在 M 执行，目标平台须与 M 相同。下面使用有 root 部署权限的 SSH 别名 M，按现场替换。先确认 M 可以从 GHCR 拉取镜像并访问 Maven Central，构建机可访问 Yarn 仓库。首次解析锁文件时即使已有包缓存也可能需要联网。

冷构建会从 Git 打包 `fast-crc32c`。其 Yarn Classic 安装阶段会尝试编译仅用于开发的 `sse4_crc32`，可能触发 `YN0058`。下方单独准备这个依赖，临时 Yarn Classic 设置只对这一步生效。主项目正常执行安装脚本并按原锁文件校验所有包。CodeMirror 的 Git 依赖需要执行 prepare，不要对整个构建禁用安装脚本。

```bash
set -euo pipefail
M_SSH=M
native=$(ssh "$M_SSH" "docker version --format '{{.Server.Os}}/{{.Server.Arch}}'")
platform=${CUBE_PLATFORM:-$native}
case "$platform" in linux/amd64|linux/arm64) ;; *) echo "不支持的平台 $platform" >&2; exit 1;; esac
test "$platform" = "$native" || { echo "M 为 $native，与目标 $platform 不符" >&2; exit 1; }
work=$(mktemp -d)
cd "$work"
git clone --depth 1 --branch cube-server-pro https://github.com/adm-cube-infra/Ayakaleaf.git repo
revision=$(git -C repo rev-parse HEAD)
tree=$work/src
mkdir "$tree"
git -C repo archive HEAD | tar xf - -C "$tree"
cd "$tree"
export CYPRESS_INSTALL_BINARY=0 NODE_OPTIONS=--max-old-space-size=4850 YARN_ENABLE_IMMUTABLE_INSTALLS=false
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test "$(yarn --version)" = 4.18.0
(
(
# 从项目清单中的固定引用预取单个 Git 包，使用主项目的本地缓存。
export COREPACK_HOME="${COREPACK_HOME:-${XDG_CACHE_HOME:-$HOME/.cache}/node/corepack}"
export HOME="$work/yarn-home"
mkdir -p "$HOME" "$work/crc" "$tree/.yarn/cache"
printf '%s\n' '--install.ignore-scripts true' > "$HOME/.yarnrc"
cd "$work/crc"
printf 'approvedGitRepositories:\n  - "https://github.com/overleaf/node-fast-crc32c.git"\nenableGlobalCache: false\n' >.yarnrc.yml
python3 - "$tree/yarn.lock" <<'PYCRC'
import json,re,sys
from pathlib import Path
ref, = re.findall(r'^"fast-crc32c@(overleaf/node-fast-crc32c#[0-9a-f]{40})":', Path(sys.argv[1]).read_text(), re.M)
Path("package.json").write_text(json.dumps({"private":True,"dependencies":{"fast-crc32c":ref}}))
PYCRC
yarn install --mode=update-lockfile
cp .yarn/cache/fast-crc32c-https-*.zip "$tree/.yarn/cache/"
)
yarn install --mode=update-lockfile
patch_dir=$(printf '%s\n' services/web/locales/locales_patches/v*/ | sort -V | tail -n1)
cp "$patch_dir"*.json services/web/locales/
for f in services/web/locales/locales_patches/added/*.json; do
 lang=$(basename "$f")
 [ "$lang" = added-translations.json ] && continue
 python3 - "services/web/locales/$lang" "$f" >"$f.tmp" <<'PYMERGE'
import json,sys
def merge(a,b):
 for key,v in b.items():
  a[key]=merge(a[key],v) if isinstance(a.get(key),dict) and isinstance(v,dict) else v
 return a
json.dump(merge(*[json.load(open(k)) for k in sys.argv[1:]]),sys.stdout,ensure_ascii=False,indent=2)
PYMERGE
 mv "$f.tmp" "services/web/locales/$lang"
done
yarn install
cd services/web
yarn run precompile-pug
yarn run extract-translations
yarn run webpack:production
)
leaf=ghcr.io/ayaka-notes/overleaf-pro:6.3.4@sha256:83eb25c091b9ddd8f7a8bd8d60ee96163e294d9467626d1097ff7913637ea2a8
bridge=ghcr.io/ayaka-notes/overleaf-pro/git-bridge:6.3.4@sha256:93763c62f26e6e58d57f225e3d52766af30136ca3df31c56c9682feed6a36bd7
cat >"$tree/Dockerfile" <<EOF
FROM $leaf
COPY services/ /overleaf/services/
COPY server-ce/init_scripts/100_history_v1_upload_size.sh /etc/my_init.d/
RUN cd /overleaf/services/web && node app/src/infrastructure/Views.mjs && node --check cube.mjs
LABEL org.opencontainers.image.revision=$revision
EOF
chmod 755 "$tree/server-ce/init_scripts/100_history_v1_upload_size.sh"
chmod -R a+rX "$tree/services"
remote=$(ssh "$M_SSH" 'mktemp -d /root/leaf-build.XXXXXXXX')
[[ $remote =~ ^/root/leaf-build\.[a-zA-Z0-9]+$ ]]
ssh "$M_SSH" "mkdir '$remote/web' '$remote/bridge'; docker pull --platform '$platform' '$leaf' && docker pull --platform '$platform' '$bridge'"
tar --exclude='*.map' --exclude='.cache' --exclude='node_modules' --exclude='*/test' --exclude='*/tests' --exclude='*/.env' \
  -czf - Dockerfile server-ce/init_scripts/100_history_v1_upload_size.sh services/{web,clsi,real-time} |
  ssh "$M_SSH" "set -e; cd '$remote/web'; tar xzf -; docker build --platform '$platform' --no-cache -t local/leaf-cube:6.3.4 ."
# 临时构建目录需包含 Maven 产物。仓库原有 .dockerignore 会排除 target。
tar -C services/git-bridge --exclude=.dockerignore --exclude=target -czf - . |
  ssh "$M_SSH" "set -e; cd '$remote/bridge'; tar xzf -; apt-get update; apt-get install -y --no-install-recommends maven openjdk-21-jdk-headless; mvn -B --no-transfer-progress package -DskipTests"
ssh "$M_SSH" "set -e; cd '$remote/bridge'; cat >Dockerfile.cube; docker build --platform '$platform' --no-cache -t local/leaf-bridge:6.3.4 -f Dockerfile.cube ." <<EOF
FROM $bridge
COPY target/writelatex-git-bridge-1.0-SNAPSHOT-jar-with-dependencies.jar /git-bridge.jar
COPY conf/envsubst_template.json /envsubst_template.json
COPY start.sh server-pro-start.sh /
LABEL org.opencontainers.image.revision=$revision
EOF
for name in leaf-cube leaf-bridge; do
  test "$(ssh "$M_SSH" "docker inspect --type=image --format '{{.Os}}/{{.Architecture}}' local/$name:6.3.4")" = "$platform"
  test "$(ssh "$M_SSH" "docker inspect --type=image --format '{{index .Config.Labels \"org.opencontainers.image.revision\"}}' local/$name:6.3.4")" = "$revision"
done
echo "构建提交 $revision，临时目录 $work 和 M 上的 $remote"
```

确认两个镜像的提交号后跳到“实例配置与状态接口”。临时目录仅用于构建，验收后可清理。

### 方式二，完整构建基础环境与服务

在干净的 AMD64 或 ARM64 构建机上使用 Docker Buildx、Git、jq 和 Bash。跨架构构建需要能执行目标架构指令的构建器或模拟器。在运行应用的主机上使用默认 docker 驱动的构建器，确保下一步能读取本地基础镜像。工作目录应为新克隆，下面的翻译准备步骤会修改构建副本。直接使用 Compose 时，按下文指定镜像标签。若选择 Ayakaleaf-toolkit，版本号与该工具的 `config/version` 保持一致。使用本地镜像，不需要运行 GitHub Actions 或推送镜像。

```bash
set -euo pipefail
git clone --branch cube-server-pro --single-branch https://github.com/adm-cube-infra/Ayakaleaf.git ayakaleaf-build
cd ayakaleaf-build
git rev-parse HEAD
platform=${CUBE_PLATFORM:-$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')}
case "$platform" in linux/amd64|linux/arm64) ;; *) echo "不支持的平台 $platform" >&2; exit 1;; esac
(

docker run --rm -v "$(pwd)":/workspace -w /workspace node:24.18.1 sh -c "corepack enable && yarn install --mode=update-lockfile"
# Apply the highest-versioned locale patch over the base locales before extracting
patch_dir=$(printf '%s\n' services/web/locales/locales_patches/v*/ | sort -V | tail -n1)
if [ -d "$patch_dir" ]; then
  echo "Applying locale patch: $patch_dir"
  cp "$patch_dir"*.json services/web/locales/
else
  echo "No locale patch directory found; skipping"
fi
# Merge the added translations over the patched locales
for f in services/web/locales/locales_patches/added/*.json; do
  [ -f "$f" ] || continue  # no added translations
  lang=$(basename "$f")
  [ "$lang" = added-translations.json ] && continue
  jq -s '.[0] * .[1]' "services/web/locales/$lang" "$f" > "$f.tmp"
  mv "$f.tmp" "services/web/locales/$lang"
done
cd ./server-ce/
cp .dockerignore ../
)

docker buildx build --platform "$platform" --load -t local/leaf-base:6.3.4 -f server-ce/Dockerfile-base .
docker buildx build --platform "$platform" --load --build-arg OVERLEAF_BASE_TAG=local/leaf-base:6.3.4 -t local/leaf-cube:6.3.4 -f server-ce/Dockerfile .
docker buildx build --platform "$platform" --load -t local/leaf-bridge:6.3.4 -f services/git-bridge/Dockerfile services/git-bridge
for name in leaf-base leaf-cube leaf-bridge; do
  test "$(docker image inspect "local/$name:6.3.4" --format '{{.Os}}/{{.Architecture}}')" = "$platform"
done
```

若构建与部署不在同机，在构建机执行 `docker save local/leaf-cube:6.3.4 local/leaf-bridge:6.3.4 | gzip >leaf-images.tar.gz`，核对校验和后在目标机执行 `docker load -i leaf-images.tar.gz`。更新时记录旧镜像 ID，保留可回滚标签。不要把配置和数据库放入构建上下文。

## 实例配置与状态接口

在门户 **应用管理** 登记独立内网 HTTPS 地址，需要外网时同时填写公网地址。保存后打开 **接入配置**，将整份 JSON 通过受保护渠道保存到 `/root/lab/ov/access.json`，权限 0600。目录用 `install -d -m700 /root/lab/ov` 创建。完成 [Portal 安装](https://github.com/adm-cube-infra/Portal/blob/main/Deploy.md) 后，以下命令在实际运行 Overleaf 的主机上以 root 连续执行。每个实例使用独立目录、域名、端口、凭据和数据卷。不要把密钥写进仓库。

**同机部署**使用 M 的 `site` 和原有管理网关，不设置 `WEB_IP`。**异机部署**在 W 准备 Portal 的 edge 目录、站点反向代理模板与 app-proxy、Docker Compose v2、Nginx、OpenSSH 和 Python 3。把以下文件放在 W 的 `/root/lab`，限制为 root 可读。

- `site` 导出与 M 相同的 `M`、`MGMT`、`ID`、`IN`、`OUT`、`SUFFIX`，另设 `WEB_IP` 为 W 的内网 IPv4。保持管理域名解析到 M、业务域名解析到 W。M 的管理接口需放行 W 的实际来源。
- W 本机的 `web.crt` 和 `web.key` 用于业务域名；由 M 提供的公开 `ca.crt` 和 `web.pub` 用于异机信任分发。不要把 M 的私钥、完整配置或凭据复制到 W。按 Portal 手册完成管理端 web_trust 登记。
- W 的状态服务只绑定业务内网地址的 TCP 9449，只允许该站点的 Docker IPv4 子网。防火墙也只放行对应网桥。每个其他实例需另选端口、项目名、接收端路径与配置文件，不能把状态入口加入外部代理。

```bash
APP=ov

set -euo pipefail
cd /root/lab
source ./site
umask 077
# APP 为本次实例目录名，接收端自动创建实例专用的 Unix Socket
mkdir -p "$APP"
export APP
python3 - <<'PY'
from pathlib import Path
import json,os,re,secrets,uuid
p=Path(os.environ["APP"])
d=json.loads((p/"access.json").read_text())
r=d["receiver"]
kind,=r["clients"]
assert r["site"]==d["client_id"] and re.fullmatch(kind+"[a-f0-9]{20}",r["site"])
assert re.fullmatch("[a-z0-9.-]+",d["CUBE_INTERNAL_HOST"])
assert re.fullmatch("[a-f0-9]{64}",d["binding_token"])
uid=uuid.UUID(d["instance"])
if uid.int in (0,2**128-1) or str(uid)!=d["instance"]:
    raise ValueError("无效的实例 UUID")
identity=p/"instance_uuid"
secret=p/"instance_key"
if identity.exists() or secret.exists():
    if identity.read_text().strip()!=str(uid) or not re.fullmatch("[a-f0-9]{64}",secret.read_text().strip()):
        raise ValueError("请核对实例目录和原始凭据")
else:
    if (p/"site").exists():
        raise ValueError("已有站点先执行旧版升级，勿重新生成实例密钥")
    with identity.open("x") as f: f.write(str(uid))
    with secret.open("x") as f: f.write(secrets.token_hex(32))
(p/"binding").write_text(d["client_id"]+" "+d["binding_token"])
for name,value in {"receiver.json":json.dumps(r),"oidc":d["client_secret"],"slo":r["clients"][kind],"site":r["site"],"host":d["CUBE_INTERNAL_HOST"]}.items():
    (p/name).write_text(value)
PY
export SITE=$(cat "$APP/site") HOST=$(cat "$APP/host")
export OV_WEB_IP="${WEB_IP:-$M}" OV_CA=/etc/ssl/certs/ca-certificates.crt
if [[ $OV_WEB_IP == "$M" ]]; then
  bash edge/install-receiver "$APP/receiver.json"
  export OV_STATUS_URL="https://$M"
else
  python3 -c 'import os,ipaddress;ipaddress.IPv4Address(os.environ["OV_WEB_IP"])'
  getent ahostsv4 "$MGMT" | awk -v ip="$M" '$1==ip{ok=1}END{exit !ok}'
  openssl x509 -in web.crt -noout -checkhost "$HOST" | grep -F 'does match'
  bash edge/install-receiver "$APP/receiver.json"
  bash edge/install-web-trust "$SITE" ov-sharelatex-1 ca.crt web.pub "$ID"
  export OV_CA="/etc/cube-edge/$SITE/trust.pem" OV_STATUS_URL="https://$HOST:9449"
fi
systemctl is-active "cube-edge-$SITE"
test -S "/run/cube-edge-$SITE/snapshot.sock"
sed "s/@SITE@/$SITE/g;s/@MGMT@/$M/g" edge/module.nginx >"/etc/nginx/$APP-module.inc"
cat >>"/etc/nginx/$APP-module.inc" <<NGINX
location ~* ^/cube/refresh(?:/|$) {
        allow $M;
        deny all;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_pass http://127.0.0.1:8081;
    }
location = /internal/cube-bindings {
    allow $M; deny all;
    client_max_body_size 64k;
    proxy_pass http://127.0.0.1:19445;
    proxy_set_header Authorization \$http_authorization;
    proxy_cache off;
    access_log off;
}
NGINX
docker build -t cube-bindings:local edge/binding-site
```

为新站点生成 `variables.env`，如需调整先编辑此文件再启动。已有站点须保留原有邀请令牌和会话密钥。`CUBE_TLS_SPKI_SHA256` 可留空，HTTPS 证书仍需有效。OIDC 回调以门户导出的 `redirect_uri` 为准。

```bash
cd /root/lab/ov
test ! -e variables.env
python3 - <<'PY'
from pathlib import Path
import os,json,secrets
d=json.loads(Path('access.json').read_text())
base='https://'+os.environ['ID']+'/application/o/'
assert d['issuer']==base+d['client_id']+'/'
cfg=dict(
    EXTERNAL_AUTH='oidc',OVERLEAF_ALLOW_PUBLIC_REGISTRATION='false',
    OVERLEAF_REQUIRE_REGISTRATION_NAME='true',OVERLEAF_CONFIG_SERVER_PRO='true',
    OVERLEAF_SITE_URL='https://'+d['CUBE_INTERNAL_HOST'],
    CUBE_HOST_SUFFIX=os.environ['SUFFIX'],CUBE_INTERNAL_DOMAIN=os.environ['IN'],
    CUBE_EXTERNAL_DOMAIN=os.environ['OUT'],CUBE_INTERNAL_HOST=d['CUBE_INTERNAL_HOST'],
    CUBE_EXTERNAL_HOST=d.get('CUBE_EXTERNAL_HOST',''),
    OVERLEAF_OIDC_PROVIDER_NAME='Cube ID',OVERLEAF_OIDC_ISSUER=d['issuer'],
    OVERLEAF_OIDC_AUTHORIZATION_URL=base+'authorize/',
    OVERLEAF_OIDC_LOGOUT_URL=d['issuer']+'end-session/',
    OVERLEAF_OIDC_TOKEN_URL=base+'token/',OVERLEAF_OIDC_USER_INFO_URL=base+'userinfo/',
    OVERLEAF_OIDC_CLIENT_ID=d['client_id'],OVERLEAF_OIDC_CLIENT_SECRET=d['client_secret'],
    CUBE_STATUS_URL=os.environ['OV_STATUS_URL'],CUBE_TOKEN=d['receiver']['clients']['overleaf'],
    CUBE_INSTANCE_UUID=d['instance'],CUBE_INSTANCE_KEY=Path('instance_key').read_text().strip(),
    CUBE_ENABLED='true',CUBE_PROVIDER_ID='oidc',CUBE_TLS_SPKI_SHA256='',
    CUBE_TIMEOUT_MS=5000,CUBE_SYNC_MS=30000,CUBE_RECHECK_MS=10000,
    OVERLEAF_INVITE_TOKEN_SECRET=secrets.token_hex(32),OVERLEAF_SESSION_SECRET=secrets.token_hex(32),
    GIT_BRIDGE_ENABLED='true',GIT_BRIDGE_HOST='git-bridge',GIT_BRIDGE_PORT=8000)
Path('variables.env').write_text(''.join(k+'='+str(v)+'\n' for k,v in cfg.items()))
PY
chmod 600 variables.env

cd /root/lab/ov
cat >/etc/nginx/ov-extra.inc <<'NGINX'
location ^~ /git/ {
  proxy_pass http://127.0.0.1:8081;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto https;
  client_max_body_size 256m;
}
NGINX
bash ../app-proxy ov 8081
cat >status.template <<'NGINX'
# Include in the Overleaf adapter TLS server.
location ~ "^/overleaf/(?:external/)?[0-9a-f-]{36}$" {
    access_log off;
    if ($request_method != GET) { return 405; }
    if ($http_authorization != "Bearer __CUBE_TOKEN__") { return 401; }
    proxy_pass_request_headers off;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_cache off;
    proxy_read_timeout 5s;
    add_header Cache-Control "no-store" always;
    add_header X-Cube-Policy $upstream_status always;
    proxy_pass http://unix:/var/lib/cube-edge/local/status.sock;
}

location ~ "^/slo/(check|logout)$" {
    access_log off;
    if ($request_method != POST) { return 405; }
    if ($http_authorization != "Bearer __CUBE_TOKEN__") { return 401; }
    proxy_pass_request_headers off;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-Cube-Subject $http_x_cube_subject;
    proxy_set_header X-Cube-Session $http_x_cube_session;
    proxy_cache off;
    proxy_pass http://unix:/var/lib/cube-edge/local/slo.sock;
}
NGINX
python3 - <<'PY'
from pathlib import Path
s=Path("status.template").read_text().replace("__CUBE_TOKEN__",Path("slo").read_text().strip())
s=s.replace("/var/lib/cube-edge/local","/var/lib/cube-edge-"+Path("site").read_text().strip()+"/local")
Path("/etc/nginx/ov-status.inc").write_text(s)
PY
chmod 600 /etc/nginx/ov-status.inc
```

## 启动 MongoDB、Redis、Web 和 Git Bridge

使用下列 Compose 或 [Ayakaleaf-toolkit](https://github.com/adm-cube-infra/Ayakaleaf-toolkit/blob/master/Deploy.md) 二选一。参考配置使用前者。先限制站点到可信管理员来源，配置完首位管理员再放开。MongoDB 8 要求宿主机支持相应 CPU 指令集。

```bash
cd /root/lab/ov
printf 'ID=%s\nM=%s\nOV_HOST=%s\nOV_WEB_IP=%s\nOV_CA=%s\nCOMPOSE_PROJECT_NAME=ov\n' "$ID" "$M" "$HOST" "$OV_WEB_IP" "$OV_CA" >.env
cat >compose.yaml <<'YAML'
services:
  bindings:
    image: cube-bindings:local
    restart: unless-stopped
    ports: ["127.0.0.1:19445:8080"]
    read_only: true
    volumes:
      - ./binding:/run/binding:ro
      - ./instance_uuid:/run/instance_uuid:ro
      - ./instance_key:/run/instance_key:ro
  mongo:
    image: mongo:8.0@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c
    command:
    - --replSet
    - overleaf
    - --bind_ip_all
    - --wiredTigerCacheSizeGB
    - '0.3'
    volumes:
    - mongo:/data/db
    restart: unless-stopped
  redis:
    image: redis:7.4@sha256:19f8c410eb398a34e767a57c9fd37cb9fb6e8c7b34439db8e8b856d861c10669
    volumes:
    - redis:/data
    restart: unless-stopped
  sharelatex:
    image: local/leaf-cube:6.3.4
    restart: unless-stopped
    depends_on:
    - mongo
    - redis
    ports:
    - 127.0.0.1:8081:80
    volumes:
    - data:/var/lib/overleaf
    - ${OV_CA}:/cube.crt:ro
    env_file:
    - variables.env
    environment:
      OVERLEAF_MONGO_URL: mongodb://mongo/sharelatex?replicaSet=overleaf
      OVERLEAF_REDIS_HOST: redis
      REDIS_HOST: redis
      V1_HISTORY_URL: http://sharelatex:3100/api
      OVERLEAF_BEHIND_PROXY: 'true'
      OVERLEAF_SECURE_COOKIE: 'true'
      NODE_EXTRA_CA_CERTS: /cube.crt
    extra_hosts:
    - ${ID}:${M}
    - ${OV_HOST}:${OV_WEB_IP}
  git-bridge:
    image: local/leaf-bridge:6.3.4
    pull_policy: never
    restart: unless-stopped
    command:
    - /server-pro-start.sh
    user: root
    environment:
      GIT_BRIDGE_API_BASE_URL: http://sharelatex:3000/api/v0
      GIT_BRIDGE_OAUTH2_SERVER: http://sharelatex
      GIT_BRIDGE_POSTBACK_BASE_URL: http://git-bridge:8000
      GIT_BRIDGE_ROOT_DIR: /data
      GIT_BRIDGE_JVM_ARGS: -Xms32m -Xmx384m -XX:+ExitOnOutOfMemoryError
      GIT_BRIDGE_USER_PASSWORD_ENABLED: 'false'
    volumes:
    - gitdata:/data
volumes:
  mongo: {}
  data: {}
  redis: {}
  gitdata: {}

YAML
for name in leaf-cube leaf-bridge; do
  test "$(docker image inspect "local/$name:6.3.4" --format '{{.Os}}/{{.Architecture}}')" = "$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
done
docker compose config --quiet
docker compose up -d mongo redis
until docker compose exec -T mongo mongosh </dev/null --quiet --eval 'db.adminCommand({ping:1}).ok' >/dev/null;do sleep 3;done
docker compose exec -T mongo mongosh </dev/null --quiet --eval 'if(!db.hello().setName) rs.initiate({_id:"overleaf",members:[{_id:0,host:"mongo:27017"}]})'
until docker compose exec -T mongo mongosh </dev/null --quiet --eval 'quit(db.hello().isWritablePrimary?0:1)';do sleep 2;done

subnet=$(docker network inspect ov_default --format '{{(index .IPAM.Config 0).Subnet}}')
if [[ $OV_WEB_IP == "$M" ]]; then
  if ! grep -Fq 'include /etc/nginx/ov-status.inc;' /etc/nginx/conf.d/internal.conf; then
    sed -i "/include .*edge\/logout.nginx;/a\ include /etc/nginx/ov-status.inc;" /etc/nginx/conf.d/internal.conf
    sed -i "0,/allow $M; deny all;/s|allow $M; deny all;|allow $M; allow $subnet; deny all;|" /etc/nginx/conf.d/internal.conf
  fi
else
  python3 -c 'import sys,ipaddress;ipaddress.IPv4Network(sys.argv[1])' "$subnet"
  cat >/etc/nginx/conf.d/ov-adapter.conf <<NGINX
geo \$cube_ov_source {
    default 0;
    $subnet 1;
}
server {
    listen $OV_WEB_IP:9449 ssl;
    server_name $HOST;
    ssl_certificate /root/lab/web.crt;
    ssl_certificate_key /root/lab/web.key;
    access_log off;
    if (\$cube_ov_source = 0) { return 403; }
    if (\$ssl_server_name != $HOST) { return 421; }
    if (\$host != $HOST) { return 421; }
    include /etc/nginx/ov-status.inc;
    location / { return 404; }
}
NGINX
fi
nginx -t && systemctl reload nginx
docker compose up -d --pull never sharelatex git-bridge
curl -fsS --retry 60 --retry-all-errors --retry-delay 3 --max-time 5 \
  http://127.0.0.1:8081/status -o /dev/null || exit 1
docker compose up -d --pull never bindings
docker compose ps
```

上段从 `subnet=$(...)` 开始的命令把本实例容器网段加入管理 IP 虚拟主机，并装载状态接口。其他部署方式需要替换实际网络名。多实例使用不同的状态服务 HTTPS 地址、令牌和独立的 Nginx 虚拟主机，不要把第二份同路径的状态规则加进同一个 server。异机时将状态接口放在 Overleaf 所在主机的内网 HTTPS 虚拟主机，调整 `CUBE_STATUS_URL` 和证书，接收端回调仍指向管理机。

异机部署时，先在 W 本机运行 `curl -sS --resolve "$HOST:9449:$OV_WEB_IP" -o /dev/null -w '%{http_code}\n' "https://$HOST:9449/"`。来源不属于应用网段，应返回 403。确认 `docker compose exec -T sharelatex getent hosts "$HOST"` 解析到 W。删除、重建 Docker 网桥后先核对 ov_default 的新子网，重新生成状态入口的来源规则，再复验。只更新原路径的站点证书时，检查并重载 Nginx 即可。

门户中启用应用并授权。访问 `/oidc/login`，核对跳转到项目页，创建项目并保存，生成 Git Token。使用 `git ls-remote https://git@站点域名/git/项目ID HEAD`，按提示输入令牌。检查撤权、退出、管理员来源与独立账号。遇到 502 先看 `docker compose logs --tail=100 sharelatex git-bridge`，核对 Git Bridge 路径、MongoDB 主节点和证书。升级前备份 Mongo、data、gitdata、variables.env 及原镜像；用 `docker compose stop` 停站，保留卷。沙箱编译另见 [TeX Live](https://github.com/adm-cube-infra/Ayakaleaf-texlive-full/blob/main/Deploy.md)。

## 实例归属与旧版升级

在 IAM 登记时可以指定完整 UUID 或由管理端分配。新站点使用接入 JSON 的 `instance` 和独立生成的 32 字节随机密钥。首次启动只会自动登记空库。MongoDB 的 `CUBE_INSTANCE` 集合保存 UUID 和密钥证明。服务和身份关联端校验数据库归属，UUID、密钥或关联请求的实例不匹配时拒绝访问。接入凭据轮换不更换实例密钥。

恢复原站点时，需同时恢复数据库、原配置、`instance_uuid` 和 `instance_key`，将密钥和数据库备份分开保管。不要重新生成密钥或修改数据库归属记录。删除后重新登记的站点须使用新目录和空库。

**仅限已核实归属且没有实例标记的旧库**。先在 IAM 进入维护，备份数据库、站点数据、配置、原镜像和密钥。根据原 IAM 接入记录、站点标识、数据库备份及实际卷核对归属，来源不明时停止。部署同版 Portal 和身份关联镜像，按本文 Compose 示例补齐 `instance_uuid`、`instance_key` 的只读挂载并选择新镜像。以下命令仅适合本文目录与未改动的旧配置格式。请勿将一次性接管变量长期写入配置。仅在确认旧站点的原始接入文件、密钥和配置都在手时执行，严禁将接管流程用于已移除的实例。

```bash
set -euo pipefail
cd /root/lab/ov
umask 077
docker compose stop bindings sharelatex
python3 - <<'PYINSTANCE'
from pathlib import Path
import json,secrets,uuid
d=json.loads(Path("access.json").read_text())
uid=uuid.UUID(d["instance"])
assert uid.int not in (0,2**128-1) and str(uid)==d["instance"]
assert d["client_id"]==Path("site").read_text().strip()
assert Path("binding").read_text().split()==[d["client_id"],d["binding_token"]]
key=secrets.token_hex(32)
assert not Path("instance_uuid").exists() and not Path("instance_key").exists()
with Path("instance_uuid").open("x") as f: f.write(str(uid))
with Path("instance_key").open("x") as f: f.write(key)
cfg=Path("variables.env")
env=cfg.read_text()
assert "OVERLEAF_OIDC_CLIENT_ID="+d["client_id"] in env.splitlines()
assert "CUBE_INSTANCE_UUID=" not in env and "CUBE_INSTANCE_KEY=" not in env
cfg.write_text(env.rstrip("\n")+"\nCUBE_INSTANCE_UUID="+str(uid)+"\nCUBE_INSTANCE_KEY="+key+"\n")
PYINSTANCE
chmod 600 instance_key instance_uuid
printf 'services:\n  sharelatex:\n    environment:\n      CUBE_ADOPT_INSTANCE_UUID: "%s"\n' "$(cat instance_uuid)" >adopt.yaml
docker compose -f compose.yaml -f adopt.yaml up -d --no-deps --pull never sharelatex
curl -fsS --retry 60 --retry-all-errors --retry-delay 3 --max-time 5 http://127.0.0.1:8081/status -o /dev/null
docker compose up -d --force-recreate --no-deps --pull never sharelatex
curl -fsS --retry 60 --retry-all-errors --retry-delay 3 --max-time 5 http://127.0.0.1:8081/status -o /dev/null
docker compose up -d --force-recreate --no-deps --pull never bindings
```

重新启用前确认健康检查、IAM 接入配置与应用数据一致，并保存新生成的凭据。失败时保留维护状态，核对日志和数据卷，必要时用旧镜像与配套备份整体回滚。

## 存量身份关联

使用同版 Portal 的 `edge/binding-site`，在业务站点构建一个独立关联服务。将本站 `binding`、`instance_uuid`、`instance_key` 按上文只读挂入容器，文件权限 0600。每个站点分配不同回环端口，并同时调整 Compose 与内网 nginx。异机时 `allow` 填写管理端实际源地址。外网虚拟主机不得包含 `-module.inc`。在应用就绪后启用，门户先核对接收端与关联端的实例和凭据。升级时重新导出接入配置，先备份数据再重建容器。使用默认 oidc 提供方、同一网络内的 mongo 和 redis 以及支持事务的 Mongo 副本集。将关联服务接到对应实例网络。

使用隔离账号验证关联、冻结和恢复。核对原数据仍在、旧密码和旧令牌失效。收到超时提示时先查门户审计。若恢复密码回包丢失，按独立账号重置流程重新设置，审计不会保存明文。

## 上线后的地址与密钥变更

接收端使用与 Portal 同版的完整 `edge/` 目录。安装器会在 `/etc/cube-edge/<实例 ID>/app-path` 保存接入目录的绝对路径，并安装 `site_keys.py`。保留接入目录的 `access.json`、`site`、`receiver.json` 和凭据文件，目录仅限 root 写入。每个实例单独建目录和 Compose 项目。已有实例升级时，重新执行本文的 install-receiver 步骤并更新 Nginx 的 module 配置后重载，异机还需重新安装 [Portal 的受限 SSH 接收程序](https://github.com/adm-cube-infra/Portal/blob/main/Deploy.md)。

1. 先让应用进入维护并等待策略生效。轮换会重建业务 Web 容器，提前通知使用者。
2. 在应用管理中点击“轮换接入密钥”。管理端根据实例 ID 分发 OIDC、推送、统一退出和身份关联密钥，台账另有摘要密钥。若显示同步中，检查 `cube-policy`、`cube-cert@*` 和接收端日志。请勿用旧接入配置覆盖更新后的文件。
3. 核对业务域名、反向代理、OIDC 回调及接收端，异机使用稳定的内网域名。仅更新域名解析时无需轮换。
4. 启用并等待生效，用新浏览器会话从门户访问服务，检查已有业务数据及统一退出。

使用非默认内部状态配置路径时，执行 install-receiver 前设置 CUBE_STATUS_PATH，指向此站点独占的状态配置文件。轮换重载 Nginx 并重建 sharelatex 和 bindings，保留 MongoDB、Redis、项目卷和 Git Bridge。

轮换时使用维护状态。同步部署同版 Portal 的策略投影与接收端。接收端返回 423 表示维护中，业务请求被拒绝，站点不会因此删除用户的 Git Token。撤销使用权或禁用用户会清理 Git Token。恢复后，若发现有尚未处理的撤权记录，需清理完成才能访问。字段 CUBE_CLEANED_THROUGH 保存最近一次已完成清理的撤权时间。
