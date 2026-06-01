import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './styles.css';

const mapLevels = [
  {
    key: 'china',
    adcode: '100000',
    title: '中国地图',
    crumb: '中国',
    file: './maps/100000_full.json',
    hint: '点击行政区查看信息，江苏省可继续下钻',
    next: {
      adcode: '320000',
      target: 'jiangsu',
      label: '进入江苏省地图',
    },
  },
  {
    key: 'jiangsu',
    adcode: '320000',
    title: '江苏省地图',
    crumb: '江苏',
    file: './maps/320000_full.json',
    hint: '点击城市查看信息，盐城市可继续下钻',
    next: {
      adcode: '320900',
      target: 'yancheng',
      label: '进入盐城市地图',
    },
  },
  {
    key: 'yancheng',
    adcode: '320900',
    title: '盐城市地图',
    crumb: '盐城',
    file: './maps/320900_full.json',
    hint: '点击区县查看人口、面积和数据来源',
  },
];

const levelByKey = new Map(mapLevels.map((level, index) => [level.key, { ...level, index }]));
const levelByAdcode = new Map(mapLevels.map((level) => [level.adcode, level.key]));
const geoJsonCache = new Map();
const layerByAdcode = new Map();
const searchIndex = [];

const mapEl = document.querySelector('#map');
const titleEl = document.querySelector('#page-title');
const breadcrumbEl = document.querySelector('#breadcrumb');
const backButton = document.querySelector('#back-button');
const hintEl = document.querySelector('#map-hint');
const legendEl = document.querySelector('#legend');
const layerSelect = document.querySelector('#layer-select');
const searchForm = document.querySelector('#search-form');
const searchInput = document.querySelector('#search-input');
const searchOptions = document.querySelector('#search-options');

const map = L.map(mapEl, {
  attributionControl: false,
  zoomControl: false,
  minZoom: 3,
  maxZoom: 10,
  zoomSnap: 0.25,
  wheelPxPerZoomLevel: 80,
});

L.control.zoom({ position: 'bottomright' }).addTo(map);

let activeLevel = levelByKey.get('china');
let activeGeoLayer = null;
let activeLabelLayer = null;
let activeMetric = 'density';
let regionData = {};
let layerConfig = [];
let metricBreaks = [];
let focusedLayer = null;

function normalizeAdcode(value) {
  return String(value ?? '');
}

function isValidFeature(feature) {
  const props = feature.properties ?? {};
  return props.name && /^\d+$/.test(normalizeAdcode(props.adcode));
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`无法加载数据：${path}`);
  }
  return response.json();
}

async function loadGeoJson(level) {
  if (geoJsonCache.has(level.key)) {
    return geoJsonCache.get(level.key);
  }

  const geoJson = await loadJson(level.file);
  geoJson.features = geoJson.features.filter(isValidFeature);
  geoJsonCache.set(level.key, geoJson);
  return geoJson;
}

async function loadRegionData() {
  regionData = await loadJson('./data/regions.json');
}

async function loadLayerConfig() {
  layerConfig = await loadJson('./data/layers.json');
  layerSelect.innerHTML = layerConfig
    .map((layer) => `<option value="${layer.key}">${layer.name}</option>`)
    .join('');
  layerSelect.value = activeMetric;
}

function getRegionRecord(adcode, fallbackName) {
  const key = normalizeAdcode(adcode);
  return {
    adcode: key,
    name: fallbackName,
    ...(regionData[key] ?? {}),
  };
}

function getMetricValue(record, metricKey = activeMetric) {
  if (metricKey === 'density') {
    const population = Number(record.population);
    const area = Number(record.area);
    if (!population || !area) return null;
    return population / area;
  }

  const value = Number(record[metricKey]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function formatNumber(value, fractionDigits = 0) {
  if (!Number.isFinite(value)) return '暂无数据';
  return new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function formatPopulation(record) {
  const value = Number(record.population);
  if (!value) return '暂无数据';
  return `${formatNumber(value / 10000, 2)} 万人${record.populationYear ? `（${record.populationYear}）` : ''}`;
}

function formatArea(record) {
  const value = Number(record.area);
  if (!value) return '暂无数据';
  return `${formatNumber(value, 2)} 平方公里${record.areaYear ? `（${record.areaYear}）` : ''}`;
}

function formatDensity(record) {
  const value = getMetricValue(record, 'density');
  if (!value) return '暂无数据';
  return `${formatNumber(value, 1)} 人/平方公里`;
}

function getActiveLayerConfig() {
  return layerConfig.find((layer) => layer.key === activeMetric) ?? layerConfig[0];
}

function updateMetricBreaks(geoJson) {
  const values = geoJson.features
    .map((feature) => {
      const props = feature.properties;
      const record = getRegionRecord(props.adcode, props.name);
      return getMetricValue(record);
    })
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);

  if (!values.length) {
    metricBreaks = [];
    return;
  }

  const min = values[0];
  const max = values[values.length - 1];
  if (min === max) {
    metricBreaks = [min, max];
    return;
  }

  const step = (max - min) / 5;
  metricBreaks = Array.from({ length: 6 }, (_, index) => min + step * index);
}

function colorForValue(value) {
  if (!Number.isFinite(value) || !metricBreaks.length) return '#d9ddd4';
  const palette = ['#e9f2d8', '#cfe6b6', '#9fd18d', '#67b56f', '#2f855a'];
  if (metricBreaks.length === 2) return palette[3];
  const index = Math.min(
    palette.length - 1,
    Math.max(0, Math.floor(((value - metricBreaks[0]) / (metricBreaks.at(-1) - metricBreaks[0])) * palette.length)),
  );
  return palette[index];
}

function styleFeature(feature) {
  const props = feature.properties;
  const record = getRegionRecord(props.adcode, props.name);
  const value = getMetricValue(record);

  return {
    color: '#315347',
    weight: 1,
    opacity: 0.82,
    fillColor: colorForValue(value),
    fillOpacity: 0.86,
  };
}

function resetFocusedLayer() {
  if (!focusedLayer || !activeGeoLayer) return;
  activeGeoLayer.resetStyle(focusedLayer);
  focusedLayer = null;
}

function highlightLayer(layer, keep = false) {
  if (keep) resetFocusedLayer();
  layer.setStyle({
    color: '#12251f',
    weight: 3,
    fillOpacity: 0.96,
  });
  layer.bringToFront();
  if (keep) focusedLayer = layer;
}

function buildPopupHtml(feature) {
  const props = feature.properties;
  const adcode = normalizeAdcode(props.adcode);
  const record = getRegionRecord(adcode, props.name);
  const canDrill = activeLevel.next?.adcode === adcode;
  const source = record.source || '暂无可追溯数据源';
  const updatedAt = record.updatedAt ? `<span>${record.updatedAt}</span>` : '';

  return `
    <article class="region-popup">
      <header>
        <span class="popup-code">${adcode}</span>
        <h2>${record.name}</h2>
      </header>
      <dl>
        <div><dt>人口</dt><dd>${formatPopulation(record)}</dd></div>
        <div><dt>面积</dt><dd>${formatArea(record)}</dd></div>
        <div><dt>人口密度</dt><dd>${formatDensity(record)}</dd></div>
      </dl>
      <p class="popup-source">数据来源：${source} ${updatedAt}</p>
      ${
        canDrill
          ? `<button class="popup-drill" type="button" data-target="${activeLevel.next.target}">${activeLevel.next.label}</button>`
          : ''
      }
    </article>
  `;
}

function openRegionPopup(layer) {
  const bounds = layer.getBounds();
  layer.bindPopup(buildPopupHtml(layer.feature), {
    className: 'map-popup',
    closeButton: true,
    maxWidth: 320,
  });
  layer.openPopup(bounds.getCenter());
}

function attachFeatureEvents(feature, layer) {
  const props = feature.properties;
  const adcode = normalizeAdcode(props.adcode);
  layerByAdcode.set(adcode, layer);
  layer.bindTooltip(props.name, {
    sticky: true,
    direction: 'top',
    className: 'region-tooltip',
  });

  layer.on({
    mouseover: () => highlightLayer(layer),
    mouseout: () => {
      if (focusedLayer !== layer) activeGeoLayer.resetStyle(layer);
    },
    click: () => {
      highlightLayer(layer, true);
      openRegionPopup(layer);
    },
  });
}

function getFeatureLabelPoint(feature) {
  const props = feature.properties ?? {};
  const point = props.centroid ?? props.center;
  if (!Array.isArray(point) || point.length < 2) return null;
  return [point[1], point[0]];
}

function buildLabelLayer(geoJson, level) {
  const labels = geoJson.features
    .map((feature) => {
      const labelPoint = getFeatureLabelPoint(feature);
      if (!labelPoint) return null;

      return L.marker(labelPoint, {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: `region-label region-label-${level.key}`,
          html: `<span>${feature.properties.name}</span>`,
          iconSize: [0, 0],
        }),
      });
    })
    .filter(Boolean);

  return L.layerGroup(labels);
}

function setBreadcrumb(level) {
  breadcrumbEl.innerHTML = '';

  mapLevels.slice(0, level.index + 1).forEach((item, index) => {
    const crumb = document.createElement('button');
    crumb.type = 'button';
    crumb.className = 'breadcrumb-item';
    crumb.textContent = item.crumb;
    crumb.disabled = index === level.index;
    crumb.addEventListener('click', () => renderLevel(item.key));
    breadcrumbEl.appendChild(crumb);

    if (index < level.index) {
      const separator = document.createElement('span');
      separator.className = 'breadcrumb-separator';
      separator.textContent = '/';
      breadcrumbEl.appendChild(separator);
    }
  });
}

function updateLegend() {
  const config = getActiveLayerConfig();
  if (!config) return;

  if (!metricBreaks.length) {
    legendEl.innerHTML = `
      <h2>${config.name}</h2>
      <p>当前层级暂无可视化数据</p>
    `;
    return;
  }

  const ranges =
    metricBreaks.length === 2
      ? `<li><span style="background:#67b56f"></span>${formatNumber(metricBreaks[0], 1)} ${config.unit}</li>`
      : ['#e9f2d8', '#cfe6b6', '#9fd18d', '#67b56f', '#2f855a']
          .map((color, index) => {
      const start = metricBreaks[index];
      const end = metricBreaks[index + 1];
      return `<li><span style="background:${color}"></span>${formatNumber(start, 1)} - ${formatNumber(end, 1)} ${config.unit}</li>`;
    })
    .join('');

  legendEl.innerHTML = `
    <h2>${config.name}</h2>
    <ul>${ranges}</ul>
    <p>灰色表示暂无数据</p>
  `;
}

async function renderLevel(key, focusAdcode = null) {
  const level = levelByKey.get(key);
  if (!level) return;

  activeLevel = level;
  resetFocusedLayer();
  layerByAdcode.clear();
  titleEl.textContent = level.title;
  hintEl.textContent = level.hint;
  mapEl.setAttribute('aria-label', level.title);
  backButton.disabled = level.index === 0;
  setBreadcrumb(level);

  const geoJson = await loadGeoJson(level);
  updateMetricBreaks(geoJson);

  if (activeGeoLayer) {
    activeGeoLayer.removeFrom(map);
  }
  if (activeLabelLayer) {
    activeLabelLayer.removeFrom(map);
  }

  activeGeoLayer = L.geoJSON(geoJson, {
    style: styleFeature,
    onEachFeature: attachFeatureEvents,
  }).addTo(map);
  activeLabelLayer = buildLabelLayer(geoJson, level).addTo(map);

  map.fitBounds(activeGeoLayer.getBounds(), {
    padding: [28, 28],
    animate: true,
  });

  updateLegend();

  if (focusAdcode) {
    window.setTimeout(() => focusRegion(focusAdcode, true), 220);
  }
}

async function buildSearchIndex() {
  searchIndex.length = 0;

  for (const level of mapLevels) {
    const geoJson = await loadGeoJson(level);
    geoJson.features.forEach((feature) => {
      const props = feature.properties;
      const adcode = normalizeAdcode(props.adcode);
      searchIndex.push({
        adcode,
        name: props.name,
        levelKey: level.key,
      });
    });
  }

  const unique = new Map(searchIndex.map((item) => [item.adcode, item]));
  searchIndex.length = 0;
  searchIndex.push(...unique.values());

  searchOptions.innerHTML = searchIndex
    .map((item) => `<option value="${item.name}">${item.adcode}</option>`)
    .join('');
}

function findSearchResult(query) {
  const text = query.trim();
  if (!text) return null;
  return (
    searchIndex.find((item) => item.name === text || item.adcode === text) ??
    searchIndex.find((item) => item.name.includes(text))
  );
}

function focusRegion(adcode, openPopup = false) {
  const layer = layerByAdcode.get(normalizeAdcode(adcode));
  if (!layer) return;

  highlightLayer(layer, true);
  map.fitBounds(layer.getBounds(), {
    padding: [60, 60],
    maxZoom: activeLevel.key === 'china' ? 6 : 9,
    animate: true,
  });

  if (openPopup) {
    openRegionPopup(layer);
  }
}

searchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = findSearchResult(searchInput.value);
  if (!result) {
    hintEl.textContent = '没有找到匹配的行政区，请换一个名称试试';
    return;
  }

  await renderLevel(result.levelKey, result.adcode);
  hintEl.textContent = `已定位到：${result.name}`;
});

layerSelect.addEventListener('change', async () => {
  activeMetric = layerSelect.value;
  await renderLevel(activeLevel.key, focusedLayer?.feature?.properties?.adcode);
});

backButton.addEventListener('click', () => {
  if (activeLevel.index === 0) return;
  renderLevel(mapLevels[activeLevel.index - 1].key);
});

map.on('popupopen', (event) => {
  const button = event.popup.getElement().querySelector('.popup-drill');
  if (!button) return;
  button.addEventListener('click', () => {
    map.closePopup();
    renderLevel(button.dataset.target);
  });
});

async function bootstrap() {
  await Promise.all([loadRegionData(), loadLayerConfig()]);
  await buildSearchIndex();
  await renderLevel('china');
}

bootstrap().catch((error) => {
  hintEl.textContent = error.message;
});
