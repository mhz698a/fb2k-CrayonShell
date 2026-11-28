import { useCallback, useState } from 'react';
import { settingsService } from '../../settings/index.js';

export function useExternalToolsConfig() {
    const [config, setConfig] = useState(
        () => settingsService.getSettings('external-tools')
    );

    const saveConfig = useCallback((nextConfig) => {
        const saved = settingsService.applySettings('external-tools', nextConfig);
        setConfig(saved);
        return saved;
    }, []);

    return { config, saveConfig };
}
