import { useEffect, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import { themeService } from '../../features/theme/index.js';
import {
    normalizeWindowsColorAutoPresetSettings
} from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import WindowsColorAutoPresetManagerDialog from './WindowsColorAutoPresetManagerDialog.jsx';

const SETTINGS_ID = 'windows.color-auto-presets';

function readSettings() {
    return normalizeWindowsColorAutoPresetSettings(
        settingsService.getSettings(SETTINGS_ID)
    );
}

export default function WindowsColorAutoPresetManagerHost({ open = false, onClose }) {
    const [settings, setSettings] = useState(readSettings);
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());

    useEffect(() => {
        const unsubscribeTheme = themeService.subscribe(setThemeSnapshot);
        const unsubscribeSettings = settingsService.subscribe((event) => {
            if (event?.type !== 'settings-applied'
                || !event.providerIds?.includes(SETTINGS_ID)) {
                return;
            }

            try {
                setSettings(readSettings());
            } catch (error) {
                console.error('[Windows Color Auto Presets] No se pudieron actualizar las reglas.', error);
            }
        });

        return () => {
            unsubscribeTheme();
            unsubscribeSettings();
        };
    }, []);

    function saveSettings(candidate) {
        const next = normalizeWindowsColorAutoPresetSettings(candidate);
        settingsService.applySettings(SETTINGS_ID, next);
        setSettings(next);
        return true;
    }

    return (
        <WindowsColorAutoPresetManagerDialog
            open={open}
            themes={themeSnapshot.themes || []}
            activeThemeId={themeSnapshot.activeThemeId}
            defaultThemeId={themeSnapshot.defaultThemeId}
            settings={settings}
            onClose={onClose}
            onSave={saveSettings}
        />
    );
}
