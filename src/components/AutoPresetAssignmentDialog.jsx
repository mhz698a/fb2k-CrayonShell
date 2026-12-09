import { useEffect, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import { themeService } from '../features/theme/index.js';
import { createThemeAutoPresetRule, normalizeThemeAutoPresetPath, readThemeAutoPresetSettings, writeThemeAutoPresetSettings } from '../features/themeAutoPreset/themeAutoPresetSettings.js';
import { backgroundAutoPresetService, backgroundImageService, createBackgroundSongRule, createBackgroundSubfolderRule, normalizeBackgroundRulePath } from '../features/backgrounds/index.js';
import { createDspAutoPresetRule, normalizeDspRulePath, readDspAutoPresetSettings, writeDspAutoPresetSettings } from '../features/dspAutoPreset/dspAutoPresetSettings.js';
const LABELS = { theme: 'Tema', background: 'Fondo', dsp: 'DSP' };
function check(result, operation) { if (!result || result.success === false) throw new Error(result?.error || ('No se pudo completar ' + operation + '.')); return result; }
export default function AutoPresetAssignmentDialog({ open = false, type = 'theme', scope = 'folder', path = '', isDemoMode = false, onClose }) {
    const dialogRef = useRef(null), [options,setOptions] = useState([]), [selectedValue,setSelectedValue] = useState('');
    const [loading,setLoading] = useState(false), [saving,setSaving] = useState(false), [error,setError] = useState('');
    useEffect(() => { const d=dialogRef.current; if (!d) return; if(open&&!d.open)d.showModal(); else if(!open&&d.open)d.close(); },[open]);
    useEffect(() => {
        if(!open)return undefined; let active=true; setLoading(true);setSaving(false);setError('');setOptions([]);setSelectedValue('');
        async function load() {
            try {
                if(isDemoMode)throw new Error('La asignación de Auto Presets requiere ejecutar CrayonShell dentro de foobar2000.');
                if(type==='theme'){
                    await themeService.initialize();await themeService.refreshSavedThemes();
                    const themes=themeService.getSnapshot().themes||[], config=readThemeAutoPresetSettings(), list=scope==='folder'?config.folderRules:config.trackRules;
                    const old=list.find(x=>normalizeThemeAutoPresetPath(x.path)===normalizeThemeAutoPresetPath(path));
                    if(active){setOptions(themes.map(x=>({value:x.id,label:x.name})));setSelectedValue(old?.themeId||themeService.getSnapshot().activeThemeId||themes[0]?.id||'');}
                } else if(type==='background'){
                    await backgroundAutoPresetService.initialize();const lib=await backgroundImageService.refreshLibrary(),config=backgroundAutoPresetService.getSnapshot();
                    const list=scope==='folder'?config.subfolderRules:config.songRules,old=list.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    if(active){setOptions((lib.images||[]).map(x=>({value:x.reference,label:x.name})));setSelectedValue(old?.image||config.defaultImage||lib.images?.[0]?.reference||'');}
                } else if(type==='dsp'){
                    const res=check(await getFooSdk().dsp.getPresets(),'la consulta de DSP Presets'),presets=Array.isArray(res.presets)?res.presets:[];
                    const config=readDspAutoPresetSettings(),list=scope==='folder'?config.folderRules:config.trackRules,old=list.find(x=>normalizeDspRulePath(x.path)===normalizeDspRulePath(path));
                    if(active){setOptions(presets.map(x=>({value:String(x.name||''),label:String(x.name||'')})).filter(x=>x.value));setSelectedValue(old?.presetName||config.defaultPreset||presets[0]?.name||'');}
                } else throw new Error('Tipo de Auto Preset no reconocido.');
            } catch(e){if(active)setError(e?.message||'No se pudieron cargar las opciones.');}
            finally{if(active)setLoading(false);}
        }
        void load();return()=>{active=false;};
    },[open,type,scope,path,isDemoMode]);
    async function save(){
        if(loading||saving||!path||!selectedValue)return;setSaving(true);setError('');
        try{
            if(type==='theme'){
                const c=readThemeAutoPresetSettings(),key=scope==='folder'?'folderRules':'trackRules',rules=[...c[key]];
                const index=rules.findIndex(x=>normalizeThemeAutoPresetPath(x.path)===normalizeThemeAutoPresetPath(path));
                const rule=index>=0?{...rules[index],path,themeId:selectedValue}:createThemeAutoPresetRule(path,selectedValue);
                if(index>=0)rules[index]=rule;else rules.push(rule);writeThemeAutoPresetSettings({...c,[key]:rules});
            } else if(type==='background'){
                const c=await backgroundAutoPresetService.initialize();
                if(scope==='folder'){
                    const old=c.subfolderRules.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    await backgroundAutoPresetService.setSubfolderRule(old?{...old,path,image:selectedValue}:createBackgroundSubfolderRule(path,selectedValue));
                } else {
                    const old=c.songRules.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    await backgroundAutoPresetService.setSongRule(old?{...old,path,image:selectedValue}:createBackgroundSongRule(path,selectedValue));
                }
            } else if(type==='dsp'){
                const c=readDspAutoPresetSettings(),key=scope==='folder'?'folderRules':'trackRules',rules=[...c[key]];
                const index=rules.findIndex(x=>normalizeDspRulePath(x.path)===normalizeDspRulePath(path));
                const rule=index>=0?{...rules[index],path,presetName:selectedValue}:createDspAutoPresetRule(path,selectedValue);
                if(index>=0)rules[index]=rule;else rules.push(rule);writeDspAutoPresetSettings({...c,[key]:rules});
            }
            onClose?.();
        }catch(e){setError(e?.message||'No se pudo guardar la regla.');}finally{setSaving(false);}
    }
    return <dialog ref={dialogRef} className="auto-preset-quick-dialog" aria-labelledby="AutoPresetQuickTitle"
        onCancel={e=>{e.preventDefault();if(!saving)onClose?.();}} onClick={e=>{if(e.target===dialogRef.current&&!saving)onClose?.();}}>
        <header><div><strong id="AutoPresetQuickTitle">Asignar {LABELS[type]||'Auto Preset'}</strong><span>Regla para {scope==='folder'?'carpeta':'canción'}</span></div>
            <button type="button" aria-label="Cerrar" onClick={onClose} disabled={saving}>×</button></header>
        <div className="auto-preset-quick-content">
            <label><span>{type==='theme'?'Tema':type==='background'?'Imagen de fondo':'DSP Preset'}</span>
                <select value={selectedValue} onChange={e=>setSelectedValue(e.currentTarget.value)} disabled={loading||saving||options.length===0}>
                    <option value="">Selecciona…</option>{options.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
                </select></label>
            <div className="auto-preset-quick-path"><span>Ruta</span><code title={path}>{path||'Ruta no disponible'}</code></div>
            {loading&&<p role="status">Cargando opciones…</p>}
            {!loading&&options.length===0&&!error&&<p role="status">{type==='background'?'No hay imágenes disponibles en la Biblioteca de fondos.':type==='dsp'?'foobar2000 no tiene DSP Presets disponibles.':'No hay temas disponibles.'}</p>}
            {error&&<p className="auto-preset-quick-error" role="alert">{error}</p>}
        </div>
        <footer><button type="button" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="button" className="is-primary" onClick={()=>void save()} disabled={loading||saving||!selectedValue||!path}>{saving?'Guardando…':'Guardar regla'}</button></footer>
    </dialog>;
}
