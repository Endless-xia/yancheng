import * as echarts from 'echarts/core';
import { GeoComponent, TooltipComponent } from 'echarts/components';
import { MapChart } from 'echarts/charts';
import { CanvasRenderer } from 'echarts/renderers';
import './styles.css';

echarts.use([GeoComponent, TooltipComponent, MapChart, CanvasRenderer]);

const drillLevels = [
  {
    key: 'china',
    name: '中国',
    title: '中国地图',
    mapName: 'china-map',
    file: './maps/100000_full.json',
    remoteFile: 'https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json',
    nextName: '江苏省',
    nextKey: 'jiangsu',
    hint: '点击江苏进入省级地图',
    aria: '中国地图',
    zoom: 1.12,
  },
  {
    key: 'jiangsu',
    name: '江苏',
    title: '江苏省地图',
    mapName: 'jiangsu-map',
    file: './maps/320000_full.json',
    remoteFile: 'https://geo.datav.aliyun.com/areas_v3/bound/320000_full.json',
    nextName: '盐城市',
    nextKey: 'yancheng',
    hint: '点击盐城进入市级地图',
    aria: '江苏省地图',
    zoom: 1.08,
  },
  {
    key: 'yancheng',
    name: '盐城',
    title: '盐城市地图',
    mapName: 'yancheng-map',
    file: './maps/320900_full.json',
    remoteFile: 'https://geo.datav.aliyun.com/areas_v3/bound/320900_full.json',
    hint: '已进入盐城市区县地图',
    aria: '盐城市地图',
    zoom: 1.04,
  },
];

const levelByKey = new Map(drillLevels.map((level, index) => [level.key, { ...level, index }]));
const geoJsonCache = new Map();

const mapEl = document.querySelector('#map');
const titleEl = document.querySelector('#page-title');
const breadcrumbEl = document.querySelector('#breadcrumb');
const backButton = document.querySelector('#back-button');
const hintEl = document.querySelector('#map-hint');

const chart = echarts.init(mapEl, null, { renderer: 'canvas' });
let activeLevel = levelByKey.get('china');

async function loadGeoJson(level) {
  if (geoJsonCache.has(level.key)) {
    return geoJsonCache.get(level.key);
  }

  let response = await fetch(level.file);
  if (!response.ok && level.remoteFile) {
    response = await fetch(level.remoteFile);
  }

  if (!response.ok) {
    throw new Error(`地图数据加载失败：${level.title}`);
  }

  const geoJson = await response.json();
  geoJsonCache.set(level.key, geoJson);
  echarts.registerMap(level.mapName, geoJson);
  return geoJson;
}

function buildMapData(geoJson) {
  return geoJson.features.map((feature) => ({
    name: feature.properties.name,
    value: 1,
  }));
}

function setBreadcrumb(level) {
  breadcrumbEl.innerHTML = '';

  drillLevels.slice(0, level.index + 1).forEach((item, index) => {
    const crumb = document.createElement('button');
    crumb.type = 'button';
    crumb.className = 'breadcrumb-item';
    crumb.textContent = item.name;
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

function setOption(level, geoJson) {
  chart.setOption(
    {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        formatter: '{b}',
        borderWidth: 0,
        backgroundColor: 'rgba(16, 30, 39, 0.92)',
        textStyle: {
          color: '#f7f2df',
          fontSize: 14,
        },
        padding: [8, 10],
      },
      geo: {
        map: level.mapName,
        roam: true,
        zoom: level.zoom,
        scaleLimit: {
          min: 0.78,
          max: 8,
        },
        itemStyle: {
          areaColor: '#d8e3d1',
          borderColor: '#426052',
          borderWidth: 1,
          shadowBlur: 18,
          shadowColor: 'rgba(32, 60, 54, 0.18)',
        },
        emphasis: {
          label: {
            show: true,
            color: '#14241f',
            fontWeight: 700,
          },
          itemStyle: {
            areaColor: '#f2c94c',
            borderColor: '#1d332b',
            borderWidth: 1.4,
          },
        },
        select: {
          disabled: true,
        },
        label: {
          show: level.key !== 'china',
          color: '#1d342c',
          fontSize: level.key === 'yancheng' ? 13 : 12,
        },
      },
      series: [
        {
          type: 'map',
          map: level.mapName,
          geoIndex: 0,
          data: buildMapData(geoJson),
        },
      ],
    },
    true,
  );
}

async function renderLevel(key) {
  const level = levelByKey.get(key);
  if (!level) return;

  activeLevel = level;
  titleEl.textContent = level.title;
  hintEl.textContent = level.hint;
  mapEl.setAttribute('aria-label', level.aria);
  backButton.disabled = level.index === 0;
  setBreadcrumb(level);

  try {
    const geoJson = await loadGeoJson(level);
    setOption(level, geoJson);
  } catch (error) {
    hintEl.textContent = error.message;
    chart.clear();
  }
}

chart.on('click', (params) => {
  if (!activeLevel.nextName || params.name !== activeLevel.nextName) {
    return;
  }

  renderLevel(activeLevel.nextKey);
});

backButton.addEventListener('click', () => {
  if (activeLevel.index === 0) return;
  renderLevel(drillLevels[activeLevel.index - 1].key);
});

window.addEventListener('resize', () => {
  chart.resize();
});

renderLevel('china');
