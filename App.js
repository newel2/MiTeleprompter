import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, Text, View, TouchableOpacity, TextInput,
  FlatList, Modal, Switch, SafeAreaView, ScrollView, Alert
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { BleManager } from 'react-native-ble-plx';
import { Buffer } from 'buffer';

const bleManager = new BleManager();

const I18N = {
  es: {
    appTitle: 'Teleprompter',
    searchPlaceholder: 'Buscar por título...',
    addText: 'Agregar Texto',
    editText: 'Editar Texto',
    import: 'Importar',
    save: 'Guardar',
    titlePlaceholder: 'Título del guion...',
    contentPlaceholder: 'Escribe o pega aquí tu texto...',
    wordCount: 'Conteo de palabras',
    settings: 'Ajustes',
    margins: 'Márgenes (Lente)',
    fontSize: 'Tamaño de letra',
    playSpeed: 'Velocidad',
    bgColor: 'Color de fondo',
    mirror: 'Modo Espejo',
    language: 'Idioma',
    loadConfig: 'Load Configuración',
    restore: 'Restaurar',
    defaultBtn: 'Default',
    bleTitle: 'Control Remoto Bluetooth',
    bleConnect: 'Conectar Control',
    bleConnected: 'Conectado',
    bleDisconnected: 'Desconectado',
  },
  en: {
    appTitle: 'Teleprompter',
    searchPlaceholder: 'Search by title...',
    addText: 'Add Text',
    editText: 'Edit Text',
    import: 'Import',
    save: 'Save',
    titlePlaceholder: 'Script title...',
    contentPlaceholder: 'Write or paste your script here...',
    wordCount: 'Word count',
    settings: 'Settings',
    margins: 'Margins (Lens)',
    fontSize: 'Font Size',
    playSpeed: 'Play Speed',
    bgColor: 'Background Color',
    mirror: 'Mirror Mode',
    language: 'Language',
    loadConfig: 'Load Configuration',
    restore: 'Restore',
    defaultBtn: 'Default',
    bleTitle: 'Bluetooth Remote Control',
    bleConnect: 'Connect Remote',
    bleConnected: 'Connected',
    bleDisconnected: 'Disconnected',
  },
};

const DEFAULT_CONFIG = {
  marginPct: 18,
  fontSize: 42,
  speed: 2.0,
  bgColor: '#000000',
  fgColor: '#ffffff',
  mirror: false,
  lang: 'es',
};

const BG_OPTIONS = [
  { bg: '#000000', fg: '#ffffff' },
  { bg: '#ffffff', fg: '#000000' },
  { bg: '#0b5d1e', fg: '#ffffff' },
  { bg: '#8b0000', fg: '#ffffff' },
  { bg: '#0a2e63', fg: '#ffffff' },
];

export default function App() {
  const [screen, setScreen] = useState('home'); // 'home' | 'editor' | 'prompter'
  const [scripts, setScripts] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [config, setConfig] = useState(DEFAULT_CONFIG);

  // Editor
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  // Prompter
  const [activeScript, setActiveScript] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const scrollViewRef = useRef(null);
  const scrollOffsetRef = useRef(0);

  // Modales y BLE
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [settingsContext, setSettingsContext] = useState('home');
  const [bleStatus, setBleStatus] = useState('Desconectado');
  const [lastBleHex, setLastBleHex] = useState('Ninguna');
  const [keyMap, setKeyMap] = useState({});
  const [learningAction, setLearningAction] = useState(null);

  const t = I18N[config.lang] || I18N.es;

  // Cargar datos guardados
  useEffect(() => {
    (async () => {
      const savedScripts = await AsyncStorage.getItem('tp_scripts');
      const savedConfig = await AsyncStorage.getItem('tp_config');
      const savedMap = await AsyncStorage.getItem('tp_ble_map');
      if (savedScripts) {
        setScripts(JSON.parse(savedScripts));
      } else {
        setScripts([{
          id: 'demo-1',
          title: 'Guion de prueba',
          content: 'Ajusta los márgenes en la ruedita de configuración para centrar el texto exactamente frente al lente de tu cámara.',
        }]);
      }
      if (savedConfig) setConfig({ ...DEFAULT_CONFIG, ...JSON.parse(savedConfig) });
      if (savedMap) setKeyMap(JSON.parse(savedMap));
    })();
  }, []);

  const updateConfig = async (patch) => {
    const next = { ...config, ...patch };
    setConfig(next);
    await AsyncStorage.setItem('tp_config', JSON.stringify(next));
  };

  const saveScriptsList = async (nextList) => {
    setScripts(nextList);
    await AsyncStorage.setItem('tp_scripts', JSON.stringify(nextList));
  };

  // Cronómetro y desplazamiento automático
  useEffect(() => {
    let timer = null;
    if (isPlaying && screen === 'prompter') {
      timer = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isPlaying, screen]);

  useEffect(() => {
    let anim = null;
    if (isPlaying && screen === 'prompter') {
      anim = setInterval(() => {
        scrollOffsetRef.current += config.speed * 1.2;
        scrollViewRef.current?.scrollTo({ y: scrollOffsetRef.current, animated: false });
      }, 16);
    }
    return () => clearInterval(anim);
  }, [isPlaying, screen, config.speed]);

  // Acciones ejecutadas por pantalla o por control BLE
  const executeAction = (action) => {
    if (action === 'play') setIsPlaying((p) => !p);
    if (action === 'stop') {
      setIsPlaying(false);
      scrollOffsetRef.current = 0;
      setElapsedSeconds(0);
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    }
    if (action === 'speedUp') updateConfig({ speed: Math.min(10, Number((config.speed + 0.5).toFixed(1))) });
    if (action === 'speedDown') updateConfig({ speed: Math.max(0.5, Number((config.speed - 0.5).toFixed(1))) });
    if (action === 'marginIn') updateConfig({ marginPct: Math.min(40, config.marginPct + 2) });
    if (action === 'marginOut') updateConfig({ marginPct: Math.max(2, config.marginPct - 2) });
    if (action === 'stepUp') {
      scrollOffsetRef.current = Math.max(0, scrollOffsetRef.current - 90);
      scrollViewRef.current?.scrollTo({ y: scrollOffsetRef.current, animated: true });
    }
    if (action === 'stepDown') {
      scrollOffsetRef.current += 90;
      scrollViewRef.current?.scrollTo({ y: scrollOffsetRef.current, animated: true });
    }
  };

  // Conexión Bluetooth BLE nativa
  const scanAndConnectBLE = () => {
    setBleStatus('Escaneando...');
    bleManager.startDeviceScan(null, null, async (error, device) => {
      if (error) {
        setBleStatus('Error BLE: ' + error.message);
        return;
      }
      if (device && device.name) {
        bleManager.stopDeviceScan();
        setBleStatus('Conectando a ' + device.name + '...');
        try {
          const connected = await device.connect();
          await connected.discoverAllServicesAndCharacteristics();
          const services = await connected.services();
          for (const service of services) {
            const chars = await service.characteristics();
            for (const char of chars) {
              if (char.isNotifiable) {
                char.monitor((err, c) => {
                  if (c && c.value) {
                    const hex = Buffer.from(c.value, 'base64').toString('hex');
                    if (!/^0+$/.test(hex)) {
                      setLastBleHex(hex);
                      handleIncomingBleCode(hex);
                    }
                  }
                });
              }
            }
          }
          setBleStatus('Conectado: ' + device.name);
        } catch (e) {
          setBleStatus('Fallo conexión: ' + e.message);
        }
      }
    });
  };

  const handleIncomingBleCode = async (hex) => {
    setLearningAction((currentLearn) => {
      if (currentLearn) {
        setKeyMap((prev) => {
          const next = { ...prev, [currentLearn]: hex };
          AsyncStorage.setItem('tp_ble_map', JSON.stringify(next));
          return next;
        });
        return null;
      }
      setKeyMap((currentMap) => {
        Object.entries(currentMap).forEach(([act, code]) => {
          if (code === hex) executeAction(act);
        });
        return currentMap;
      });
      return null;
    });
  };

  // Funciones Editor
  const openEditor = (script = null) => {
    if (script) {
      setEditingId(script.id);
      setEditTitle(script.title);
      setEditContent(script.content);
    } else {
      setEditingId(null);
      setEditTitle('');
      setEditContent('');
    }
    setScreen('editor');
  };

  const handleImportTxt = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: 'text/plain' });
      if (!res.canceled && res.assets && res.assets[0]) {
        const text = await FileSystem.readAsStringAsync(res.assets[0].uri);
        setEditContent(text);
        if (!editTitle.trim()) {
          setEditTitle(res.assets[0].name.replace(/\.txt$/i, ''));
        }
      }
    } catch (e) {
      Alert.alert('Error', 'No se pudo importar el archivo.');
    }
  };

  const handleSaveScript = () => {
    const title = editTitle.trim() || 'Sin título';
    if (editingId) {
      const updated = scripts.map((s) => (s.id === editingId ? { ...s, title, content: editContent } : s));
      saveScriptsList(updated);
    } else {
      saveScriptsList([{ id: String(Date.now()), title, content: editContent }, ...scripts]);
    }
    setScreen('home');
  };

  const wordCount = editContent.trim() ? editContent.trim().split(/\s+/).length : 0;
  const formatTime = (sec) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.container}>
      {/* ==================== PANEL 1: INICIO ==================== */}
      {screen === 'home' && (
        <View style={styles.flex1}>
          <View style={styles.topbar}>
            <TouchableOpacity onPress={() => { setSettingsContext('home'); setSettingsVisible(true); }}>
              <Text style={styles.iconText}>⚙️</Text>
            </TouchableOpacity>
            <Text style={styles.topbarTitle}>{t.appTitle}</Text>
            <TouchableOpacity onPress={() => openEditor(null)}>
              <Text style={styles.iconText}>＋</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <TextInput
              style={styles.searchInput}
              placeholder={t.searchPlaceholder}
              placeholderTextColor="#8e8e93"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <FlatList
            data={scripts.filter((s) => s.title.toLowerCase().includes(searchQuery.toLowerCase()))}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            renderItem={({ item }) => (
              <View style={styles.card}>
                <TouchableOpacity
                  style={styles.flex1}
                  onPress={() => {
                    setActiveScript(item);
                    setIsPlaying(false);
                    setElapsedSeconds(0);
                    scrollOffsetRef.current = 0;
                    setScreen('prompter');
                  }}
                >
                  <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                  <Text style={styles.cardSub} numberOfLines={1}>{item.content}</Text>
                </TouchableOpacity>
                <View style={styles.rowGap}>
                  <TouchableOpacity style={styles.smallBtn} onPress={() => openEditor(item)}>
                    <Text>✏️</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => saveScriptsList(scripts.filter((x) => x.id !== item.id))}
                  >
                    <Text>🗑️</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          />
        </View>
      )}

      {/* ==================== PANTALLA EDICIÓN ==================== */}
      {screen === 'editor' && (
        <View style={styles.flex1}>
          <View style={styles.topbar}>
            <TouchableOpacity onPress={() => setScreen('home')}>
              <Text style={styles.iconText}>←</Text>
            </TouchableOpacity>
            <Text style={styles.topbarTitle}>{editingId ? t.editText : t.addText}</Text>
            <View style={styles.rowGap}>
              <TouchableOpacity style={styles.pillBtnSec} onPress={handleImportTxt}>
                <Text style={styles.btnLabel}>{t.import}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.pillBtn} onPress={handleSaveScript}>
                <Text style={styles.btnLabel}>{t.save}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.editorArea}>
            <TextInput
              style={styles.titleInput}
              placeholder={t.titlePlaceholder}
              placeholderTextColor="#8e8e93"
              value={editTitle}
              onChangeText={setEditTitle}
            />
            <TextInput
              style={styles.contentInput}
              placeholder={t.contentPlaceholder}
              placeholderTextColor="#8e8e93"
              multiline
              textAlignVertical="top"
              value={editContent}
              onChangeText={setEditContent}
            />
            <Text style={styles.wordCount}>{t.wordCount}: {wordCount}</Text>
          </View>
        </View>
      )}

      {/* ==================== PANEL 2: TELEPROMPTER ==================== */}
      {screen === 'prompter' && activeScript && (
        <View style={[styles.flex1, { backgroundColor: config.bgColor }]}>
          <View style={styles.lensLine} pointerEvents="none" />
          <ScrollView
            ref={scrollViewRef}
            onScroll={(e) => { scrollOffsetRef.current = e.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingTop: 320,
              paddingBottom: 480,
              paddingHorizontal: `${config.marginPct}%`,
            }}
          >
            <Text
              style={{
                color: config.fgColor,
                fontSize: config.fontSize,
                lineHeight: config.fontSize * 1.45,
                textAlign: 'center',
                transform: [{ scaleX: config.mirror ? -1 : 1 }],
              }}
            >
              {activeScript.content}
            </Text>
          </ScrollView>

          <View style={styles.bottomBar}>
            <TouchableOpacity onPress={() => { setIsPlaying(false); setScreen('home'); }}>
              <Text style={styles.iconText}>←</Text>
            </TouchableOpacity>

            <View style={styles.rowGap}>
              <TouchableOpacity style={styles.playCircle} onPress={() => setIsPlaying(!isPlaying)}>
                <Text style={{ color: '#fff', fontSize: 18 }}>{isPlaying ? '⏸' : '▶'}</Text>
              </TouchableOpacity>
              <Text style={styles.timerText}>{formatTime(elapsedSeconds)}</Text>
            </View>

            <View style={styles.rowGap}>
              <TouchableOpacity onPress={() => executeAction('stop')}>
                <Text style={styles.iconText}>↺</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setSettingsContext('prompter'); setSettingsVisible(true); }}>
                <Text style={styles.iconText}>⚙️</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* ==================== MODAL DE AJUSTES + BLE ==================== */}
      <Modal visible={settingsVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t.settings}</Text>
              <TouchableOpacity onPress={() => setSettingsVisible(false)}>
                <Text style={styles.iconText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Márgenes Laterales */}
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>{t.margins}</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity style={styles.stepBtn} onPress={() => executeAction('marginOut')}>
                  <Text style={styles.btnLabel}>-</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => updateConfig({ marginPct: DEFAULT_CONFIG.marginPct })}>
                  <Text style={styles.btnLabel}>{t.defaultBtn}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => executeAction('marginIn')}>
                  <Text style={styles.btnLabel}>+</Text>
                </TouchableOpacity>
                <Text style={styles.valText}>{config.marginPct}%</Text>
              </View>
            </View>

            {/* Tamaño de letra */}
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>{t.fontSize}</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity style={styles.stepBtn} onPress={() => updateConfig({ fontSize: Math.max(18, config.fontSize - 4) })}>
                  <Text style={styles.btnLabel}>A-</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => updateConfig({ fontSize: DEFAULT_CONFIG.fontSize })}>
                  <Text style={styles.btnLabel}>{t.defaultBtn}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => updateConfig({ fontSize: Math.min(110, config.fontSize + 4) })}>
                  <Text style={styles.btnLabel}>A+</Text>
                </TouchableOpacity>
                <Text style={styles.valText}>{config.fontSize}</Text>
              </View>
            </View>

            {/* Velocidad */}
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>{t.playSpeed}</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity style={styles.stepBtn} onPress={() => executeAction('speedDown')}>
                  <Text style={styles.btnLabel}>-</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => updateConfig({ speed: DEFAULT_CONFIG.speed })}>
                  <Text style={styles.btnLabel}>{t.defaultBtn}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.stepBtn} onPress={() => executeAction('speedUp')}>
                  <Text style={styles.btnLabel}>+</Text>
                </TouchableOpacity>
                <Text style={styles.valText}>{config.speed.toFixed(1)}</Text>
              </View>
            </View>

            {/* Colores de fondo */}
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>{t.bgColor}</Text>
              <View style={styles.rowGap}>
                {BG_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.bg}
                    style={[
                      styles.swatch,
                      { backgroundColor: opt.bg },
                      config.bgColor === opt.bg && styles.swatchActive,
                    ]}
                    onPress={() => updateConfig({ bgColor: opt.bg, fgColor: opt.fg })}
                  />
                ))}
              </View>
            </View>

            {/* Modo Espejo */}
            <View style={styles.settingRow}>
              <Text style={styles.settingLabel}>{t.mirror}</Text>
              <Switch
                value={config.mirror}
                onValueChange={(v) => updateConfig({ mirror: v })}
              />
            </View>

            {/* Opciones exclusivas de Inicio */}
            {settingsContext === 'home' && (
              <>
                <View style={styles.settingRow}>
                  <Text style={styles.settingLabel}>{t.language}</Text>
                  <View style={styles.rowGap}>
                    <TouchableOpacity
                      style={[styles.stepBtn, config.lang === 'es' && { borderColor: '#0a84ff' }]}
                      onPress={() => updateConfig({ lang: 'es' })}
                    >
                      <Text style={styles.btnLabel}>Español</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.stepBtn, config.lang === 'en' && { borderColor: '#0a84ff' }]}
                      onPress={() => updateConfig({ lang: 'en' })}
                    >
                      <Text style={styles.btnLabel}>English</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.settingRow}>
                  <Text style={styles.settingLabel}>{t.loadConfig}</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => updateConfig({ ...DEFAULT_CONFIG, lang: config.lang })}
                  >
                    <Text style={styles.btnLabel}>{t.restore}</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* Panel Control Remoto BLE */}
            <View style={styles.blePanel}>
              <View style={styles.sheetHeader}>
                <Text style={styles.btnLabel}>📡 {t.bleTitle}</Text>
                <TouchableOpacity style={styles.pillBtn} onPress={scanAndConnectBLE}>
                  <Text style={styles.btnLabel}>{t.bleConnect}</Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: '#30d158', fontSize: 12, marginBottom: 8 }}>
                {bleStatus} | Última señal: {lastBleHex}
              </Text>
              <View style={styles.mapGrid}>
                {[
                  ['play', 'Start (Play)'],
                  ['stop', 'Stop (Inicio)'],
                  ['speedUp', 'Velocidad (+)'],
                  ['speedDown', 'Velocidad (-)'],
                  ['marginIn', 'Cerrar Margen (←)'],
                  ['marginOut', 'Abrir Margen (→)'],
                  ['stepUp', 'Subir (↑)'],
                  ['stepDown', 'Bajar (↓)'],
                ].map(([act, label]) => (
                  <TouchableOpacity
                    key={act}
                    style={[styles.mapBtn, keyMap[act] && { borderColor: '#30d158' }]}
                    onPress={() => setLearningAction(act)}
                  >
                    <Text style={{ color: '#fff', fontSize: 12 }}>
                      {learningAction === act ? 'Pulsa botón...' : `${label}: ${keyMap[act] || 'Asignar'}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111113' },
  flex1: { flex: 1 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topbar: {
    height: 56, paddingHorizontal: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#1c1c1e', borderBottomWidth: 1, borderColor: '#38383a',
  },
  topbarTitle: { color: '#fff', fontSize: 17, fontWeight: '600' },
  iconText: { color: '#fff', fontSize: 22, padding: 6 },
  pillBtn: { backgroundColor: '#0a84ff', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  pillBtnSec: { backgroundColor: '#2c2c2e', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  btnLabel: { color: '#fff', fontSize: 13, fontWeight: '600' },
  searchBox: { padding: 12 },
  searchInput: {
    backgroundColor: '#2c2c2e', color: '#fff', padding: 10,
    borderRadius: 10, fontSize: 15, borderWidth: 1, borderColor: '#38383a',
  },
  card: {
    backgroundColor: '#1c1c1e', padding: 14, borderRadius: 12,
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#38383a',
  },
  cardTitle: { color: '#fff', fontSize: 16, fontWeight: '600', marginBottom: 4 },
  cardSub: { color: '#98989d', fontSize: 13 },
  smallBtn: { backgroundColor: '#2c2c2e', width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  editorArea: { flex: 1, padding: 16, gap: 12, maxWidth: 760, width: '100%', alignSelf: 'center' },
  titleInput: { backgroundColor: '#1c1c1e', color: '#fff', padding: 12, borderRadius: 10, fontSize: 17, fontWeight: '600', borderWidth: 1, borderColor: '#38383a' },
  contentInput: { flex: 1, backgroundColor: '#1c1c1e', color: '#fff', padding: 14, borderRadius: 10, fontSize: 16, borderWidth: 1, borderColor: '#38383a' },
  wordCount: { color: '#98989d', textAlign: 'right', fontSize: 13 },
  lensLine: { position: 'absolute', top: '50%', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,59,48,0.4)', zIndex: 10 },
  bottomBar: {
    height: 64, paddingHorizontal: 18, backgroundColor: 'rgba(22,22,24,0.95)',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderColor: '#333',
  },
  playCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#0a84ff', alignItems: 'center', justifyContent: 'center' },
  timerText: { color: '#fff', fontSize: 17, fontWeight: '600', minWidth: 52 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { backgroundColor: '#1c1c1e', width: '100%', maxWidth: 560, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sheetTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#2c2c2e' },
  settingLabel: { color: '#fff', fontSize: 14 },
  stepBtn: { backgroundColor: '#2c2c2e', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#444' },
  valText: { color: '#fff', minWidth: 38, textAlign: 'center', fontWeight: '600' },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: '#555' },
  swatchActive: { borderColor: '#0a84ff', transform: [{ scale: 1.15 }] },
  blePanel: { backgroundColor: '#111', padding: 12, borderRadius: 10, marginTop: 12, borderWidth: 1, borderColor: '#333' },
  mapGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mapBtn: { width: '48%', backgroundColor: '#2c2c2e', padding: 8, borderRadius: 6, borderWidth: 1, borderColor: '#444' },
});
