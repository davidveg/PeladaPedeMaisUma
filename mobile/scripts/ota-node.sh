ensure_ota_dependencies() {
  if [[ -f node_modules/expo/package.json && -f node_modules/expo-router/app.plugin.js ]]; then
    return 0
  fi

  if ! command -v npm >/dev/null 2>&1; then
    printf 'O npm não foi encontrado. Instale o Node.js e confirme o PATH.\n' >&2
    return 127
  fi

  printf 'Restaurando as dependências do app a partir do package-lock.json...\n'
  npm ci --include=dev --no-audit --no-fund || return $?

  if [[ ! -f node_modules/expo/package.json || ! -f node_modules/expo-router/app.plugin.js ]]; then
    printf 'A instalação terminou, mas o Expo ou o plugin do Expo Router ainda está ausente.\n' >&2
    return 1
  fi
}

check_ota_expo_config() {
  EXPO_NO_DOTENV=1 node ./node_modules/expo/bin/cli config --json --type public >/dev/null &&
    EXPO_NO_DOTENV=1 node ./node_modules/expo-updates/bin/cli.js runtimeversion:resolve --platform android >/dev/null
}

validate_ota_node() {
  local app_name="$1"
  local config_error fallback_error

  if config_error="$(check_ota_expo_config 2>&1)"; then
    return 0
  fi

  if [[ "$(command -v node)" == /usr/local/bin/node || ! -x /usr/local/bin/node || ! -x /usr/local/bin/npx ]]; then
    printf 'O Expo não conseguiu ler a configuração de %s:\n%s\n' "$app_name" "$config_error" >&2
    return 1
  fi

  export PATH="/usr/local/bin:$PATH"
  hash -r
  if ! fallback_error="$(check_ota_expo_config 2>&1)"; then
    printf 'O Expo não conseguiu ler a configuração de %s:\n%s\n' "$app_name" "$config_error" >&2
    printf 'A leitura com /usr/local/bin/node também falhou:\n%s\n' "$fallback_error" >&2
    return 1
  fi

  printf 'Configuração validada para %s. Usando /usr/local/bin/node para o OTA.\n' "$app_name"
}
