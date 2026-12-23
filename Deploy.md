# Ayakaleaf 独立站点部署

此分支使用应用原有的身份管理机制，适合维护尚未接入统一认证的站点。若要使用 Cube ID，直接阅读 [cube-server-pro 部署指南](https://github.com/adm-cube-infra/Ayakaleaf/blob/cube-server-pro/Deploy.md)。不要对现有站点直接套用全新数据库配置。

## 从当前分支构建

在干净的 amd64 构建机上使用 Docker Buildx、Git、jq 和 Bash。在运行 Toolkit 的主机上使用默认 docker 驱动的构建器，确保下一步能读取本地基础镜像。工作目录应为新克隆，下面的翻译准备步骤会修改构建副本。版本号与 Toolkit 的 `config/version` 保持一致。使用本地镜像，不需要运行 GitHub Actions 或推送镜像。

```bash
set -euo pipefail
git clone --branch server-pro --single-branch https://github.com/adm-cube-infra/Ayakaleaf.git ayakaleaf-build
cd ayakaleaf-build
git rev-parse HEAD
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

docker buildx build --platform linux/amd64 --load -t local/leaf-base:6.3.4 -f server-ce/Dockerfile-base .
docker buildx build --platform linux/amd64 --load --build-arg OVERLEAF_BASE_TAG=local/leaf-base:6.3.4 -t local/leaf-standalone:6.3.4 -f server-ce/Dockerfile .
docker buildx build --platform linux/amd64 --load -t local/leaf-bridge:6.3.4 -f services/git-bridge/Dockerfile services/git-bridge
docker image inspect local/leaf-standalone:6.3.4 local/leaf-bridge:6.3.4 --format '{{.Id}}'
```

若构建与部署不在同机，在构建机执行 `docker save local/leaf-standalone:6.3.4 local/leaf-bridge:6.3.4 | gzip >leaf-images.tar.gz`，核对校验和后在目标机执行 `docker load -i leaf-images.tar.gz`。更新时记录旧镜像 ID，保留可回滚标签。不要把配置和数据库放入构建上下文。

## 启动站点

按 [Toolkit 部署](https://github.com/adm-cube-infra/Ayakaleaf-toolkit/blob/master/Deploy.md) 选择 `local/leaf-standalone` 和 `local/leaf-bridge`，配置站点 URL、HTTPS 代理和 MongoDB。需要注册时填写 `OVERLEAF_REQUIRE_REGISTRATION_NAME=true` 可强制姓名。用 `bin/up -d` 启动，在受控网络打开 `/launchpad` 完成第一个管理员初始化。验证登录、创建项目、保存、重新打开和 Git Token 访问。备份 MongoDB、项目文件、Git 数据、配置和旧镜像后方可升级。独立维护此分支不会自动更新 Cube 分支。
