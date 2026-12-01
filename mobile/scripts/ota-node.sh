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
