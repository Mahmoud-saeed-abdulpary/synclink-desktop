import { getDb } from '../db';
import { DEFAULT_SETTINGS, type AppSettings } from '../../../shared/types';

export class SettingsRepository {
  private ensureRow(): void {
    const existing = getDb().prepare('SELECT id FROM settings WHERE id = 1').get();
    if (!existing) {
      getDb()
        .prepare('INSERT INTO settings (id, data) VALUES (1, ?)')
        .run(JSON.stringify(DEFAULT_SETTINGS));
    }
  }

  get(): AppSettings {
    this.ensureRow();
    const row = getDb().prepare('SELECT data FROM settings WHERE id = 1').get() as { data: string };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.data) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  set(settings: AppSettings): void {
    this.ensureRow();
    getDb()
      .prepare('UPDATE settings SET data = ? WHERE id = 1')
      .run(JSON.stringify(settings));
  }

  patch(partial: Partial<AppSettings>): AppSettings {
    const current = this.get();
    const updated = { ...current, ...partial };
    this.set(updated);
    return updated;
  }

  reset(): AppSettings {
    this.set({ ...DEFAULT_SETTINGS });
    return { ...DEFAULT_SETTINGS };
  }
}

export const settingsRepo = new SettingsRepository();
