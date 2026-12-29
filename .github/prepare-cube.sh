#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
tree=$PWD
corepack enable
corepack install --global yarn@4.18.0
if ! command -v mvn >/dev/null; then sudo apt-get update; sudo apt-get install -y maven; fi
java -version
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
# Yarn Classic packs these Git dependencies in parallel against one v6 cache.
# Prime Yarn 4's project cache one at a time, preserving the pinned Git refs.
(
cd "$work"
for editor in emacs indentation-markers vim; do
  (
    mkdir "cm-$editor"
    cd "cm-$editor"
    printf 'approvedGitRepositories:\n  - "https://github.com/overleaf/codemirror-%s.git"\nenableGlobalCache: false\n' "$editor" >.yarnrc.yml
    python3 - "$tree/yarn.lock" "$editor" <<'PYCM'
import json, re, sys
from pathlib import Path
name = "codemirror-" + sys.argv[2]
ref, = re.findall(r'^"@replit/' + name + r'@(overleaf/' + name + r'#[0-9a-f]{40})":',
                  Path(sys.argv[1]).read_text(), re.M)
Path("package.json").write_text(json.dumps({"private": True, "dependencies": {"@replit/" + name: ref}}))
PYCM
    yarn install --mode=update-lockfile
    cp .yarn/cache/*codemirror-"$editor"-https-*.zip "$tree/.yarn/cache/"
  )
done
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
node <<'JS'
for (const lang of ['en', 'zh-CN']) {
  const messages = require('./locales/' + lang + '.json')
  for (const key of ['cube_email_conflict_title', 'cube_email_conflict_message', 'back_to_log_in']) {
    if (!messages[key]) throw new Error(lang + ': missing ' + key)
  }
}
JS
yarn run webpack:production
)
leaf=ghcr.io/ayaka-notes/overleaf-pro:6.3.4@sha256:83eb25c091b9ddd8f7a8bd8d60ee96163e294d9467626d1097ff7913637ea2a8
bridge=ghcr.io/ayaka-notes/overleaf-pro/git-bridge:6.3.4@sha256:93763c62f26e6e58d57f225e3d52766af30136ca3df31c56c9682feed6a36bd7
web="$RUNNER_TEMP/cube-ayakaleaf"
gitbridge="$RUNNER_TEMP/cube-git-bridge"
mkdir "$web" "$gitbridge"
cat >"$web/Dockerfile" <<EOF
FROM $leaf
COPY services/ /overleaf/services/
COPY server-ce/init_scripts/100_history_v1_upload_size.sh /etc/my_init.d/
RUN cd /overleaf/services/web && node app/src/infrastructure/Views.mjs && node --check cube.mjs && node --check cube-instance.mjs
EOF
test -s services/web/public/manifest.json
chmod 755 server-ce/init_scripts/100_history_v1_upload_size.sh
chmod -R a+rX services
tar --exclude='*.map' --exclude='.cache' --exclude='node_modules' --exclude='*/test' --exclude='*/tests' --exclude='*/.env' -cf - server-ce/init_scripts/100_history_v1_upload_size.sh services/{web,clsi,real-time} | tar xf - -C "$web"
cd services/git-bridge
mvn -B --no-transfer-progress package -DskipTests
cp target/writelatex-git-bridge-1.0-SNAPSHOT-jar-with-dependencies.jar "$gitbridge/git-bridge.jar"
cp conf/envsubst_template.json "$gitbridge/"
cat >"$gitbridge/Dockerfile" <<EOF
FROM $bridge
COPY git-bridge.jar /git-bridge.jar
COPY envsubst_template.json /envsubst_template.json
EOF
