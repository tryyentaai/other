// Condition keys shared by every provider, the script engine and the UI.
export const COND = {
  'clear':          { label: 'Clear',            icon: '☀️', wet: false, frozen: false, storm: false },
  'mostly-clear':   { label: 'Mostly clear',     icon: '🌤️', wet: false, frozen: false, storm: false },
  'partly-cloudy':  { label: 'Partly cloudy',    icon: '⛅', wet: false, frozen: false, storm: false },
  'mostly-cloudy':  { label: 'Mostly cloudy',    icon: '🌥️', wet: false, frozen: false, storm: false },
  'cloudy':         { label: 'Cloudy',           icon: '☁️', wet: false, frozen: false, storm: false },
  'fog':            { label: 'Fog',              icon: '🌫️', wet: false, frozen: false, storm: false },
  'haze':           { label: 'Haze',             icon: '🌫️', wet: false, frozen: false, storm: false },
  'smoke':          { label: 'Smoke',            icon: '🌫️', wet: false, frozen: false, storm: false },
  'drizzle':        { label: 'Drizzle',          icon: '🌦️', wet: true,  frozen: false, storm: false },
  'rain-light':     { label: 'Light rain',       icon: '🌦️', wet: true,  frozen: false, storm: false },
  'rain':           { label: 'Rain',             icon: '🌧️', wet: true,  frozen: false, storm: false },
  'rain-heavy':     { label: 'Heavy rain',       icon: '🌧️', wet: true,  frozen: false, storm: false },
  'freezing-rain':  { label: 'Freezing rain',    icon: '🧊', wet: true,  frozen: true,  storm: false },
  'sleet':          { label: 'Sleet',            icon: '🌨️', wet: true,  frozen: true,  storm: false },
  'snow-light':     { label: 'Light snow',       icon: '🌨️', wet: true,  frozen: true,  storm: false },
  'snow':           { label: 'Snow',             icon: '❄️', wet: true,  frozen: true,  storm: false },
  'snow-heavy':     { label: 'Heavy snow',       icon: '❄️', wet: true,  frozen: true,  storm: false },
  'thunder':        { label: 'Thunderstorms',    icon: '⛈️', wet: true,  frozen: false, storm: true  },
  'thunder-severe': { label: 'Severe storms',    icon: '⛈️', wet: true,  frozen: false, storm: true  },
  'hail':           { label: 'Hail',             icon: '🧊', wet: true,  frozen: true,  storm: true  },
  'windy':          { label: 'Windy',            icon: '💨', wet: false, frozen: false, storm: false },
};

export const cond = (k) => COND[k] || COND['cloudy'];

// WMO weather interpretation codes (Open-Meteo)
export function fromWMO(code, cloud = null) {
  switch (code) {
    case 0: return 'clear';
    case 1: return 'mostly-clear';
    case 2: return 'partly-cloudy';
    case 3: return (cloud != null && cloud < 88) ? 'mostly-cloudy' : 'cloudy';
    case 45: case 48: return 'fog';
    case 51: case 53: case 55: return 'drizzle';
    case 56: case 57: return 'freezing-rain';
    case 61: return 'rain-light';
    case 63: return 'rain';
    case 65: return 'rain-heavy';
    case 66: case 67: return 'freezing-rain';
    case 71: return 'snow-light';
    case 73: return 'snow';
    case 75: return 'snow-heavy';
    case 77: return 'snow-light';
    case 80: return 'rain-light';
    case 81: return 'rain';
    case 82: return 'rain-heavy';
    case 85: return 'snow-light';
    case 86: return 'snow-heavy';
    case 95: return 'thunder';
    case 96: case 99: return 'thunder-severe';
    default: return 'cloudy';
  }
}

// Apple WeatherKit conditionCode strings
export function fromWeatherKit(c) {
  const m = {
    Clear: 'clear', MostlyClear: 'mostly-clear', PartlyCloudy: 'partly-cloudy', MostlyCloudy: 'mostly-cloudy',
    Cloudy: 'cloudy', Foggy: 'fog', Haze: 'haze', Smoky: 'smoke', BlowingDust: 'haze',
    Drizzle: 'drizzle', Showers: 'rain-light', SunShowers: 'rain-light', Rain: 'rain', HeavyRain: 'rain-heavy',
    FreezingDrizzle: 'freezing-rain', FreezingRain: 'freezing-rain', Sleet: 'sleet', WintryMix: 'sleet',
    MixedRainAndSleet: 'sleet', MixedRainAndSnow: 'sleet', MixedSnowAndSleet: 'sleet',
    Flurries: 'snow-light', SunFlurries: 'snow-light', Snow: 'snow', HeavySnow: 'snow-heavy',
    BlowingSnow: 'snow', Blizzard: 'snow-heavy',
    IsolatedThunderstorms: 'thunder', ScatteredThunderstorms: 'thunder', Thunderstorms: 'thunder',
    StrongStorms: 'thunder-severe', Hurricane: 'thunder-severe', TropicalStorm: 'thunder-severe',
    Hail: 'hail', Breezy: 'windy', Windy: 'windy', Frigid: 'clear', Hot: 'clear',
  };
  return m[c] || 'cloudy';
}
