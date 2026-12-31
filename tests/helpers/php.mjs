import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// #1313: у всех сценариев telegram-notify.php одни и те же обязательные
// зависимости. Локальный telegram-config.php разработчика не копируем.
export function prepareTelegramWebroot(workdir, mockPort, extraFiles = []) {
  const webroot = join(workdir, 'public')
  mkdirSync(webroot)
  for (const file of [
    'telegram-notify.php', 'intake-shared.php', 'courses-register.php',
    'efir-mail.php', 'lead-mail.php', 'intake-mail.php', ...extraFiles,
  ]) {
    copyFileSync(new URL(`../../public/${file}`, import.meta.url), join(webroot, file))
  }
  writeFileSync(join(webroot, 'telegram-config.php'), `<?php
define('TELEGRAM_BOT_TOKEN', 'bot:test');
define('TELEGRAM_CHAT_ID', '123');
define('TELEGRAM_API_BASE', 'http://127.0.0.1:${mockPort}');
`)

  // intake_config() читает окружение раньше констант. Оставляем тестовый
  // Telegram, локальные каталоги и файловую почту, отключаем запись в courses.
  const env = {
    ...process.env,
    TELEGRAM_BOT_TOKEN: '',
    TELEGRAM_CHAT_ID: '',
    TELEGRAM_API_BASE: '',
    COURSES_TOKEN: '',
    REGISTRATIONS_DIR: '',
    NOTIFY_SPOOL_DIR: '',
    INTAKE_MAIL_TRANSPORT: 'file',
    INTAKE_MAIL_FILE: join(workdir, 'mail.jsonl'),
  }
  return { webroot, env }
}
