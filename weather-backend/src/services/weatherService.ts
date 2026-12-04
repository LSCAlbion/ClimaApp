import axios from 'axios';
import type { WeatherData, GeocodingResponse, HourlyForecast, DailyForecast } from '../types/weather.js';
import { getConditionDescription } from '../utils/wmoCodes.js';
import { weatherCache } from '../config/cache.js';

const PUBLIC_GEOCODING_API = 'https://geocoding-api.open-meteo.com/v1/search';
const CUSTOMER_GEOCODING_API = 'https://customer-geocoding-api.open-meteo.com/v1/search';
const PUBLIC_FORECAST_API = 'https://api.open-meteo.com/v1/forecast';
const CUSTOMER_FORECAST_API = 'https://customer-api.open-meteo.com/v1/forecast';

const HTTP_HEADERS = {
  'User-Agent': 'ClimaApp-BFF/1.0 (https://github.com/LSCAlbion/ClimaApp)',
  'Accept-Encoding': 'gzip,deflate,compress',
};

export class AppError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

function getOpenMeteoConfig() {
  const apiKey = process.env.OPEN_METEO_API_KEY?.trim();
  return {
    apiKey: apiKey || undefined,
    geocodingUrl: apiKey ? CUSTOMER_GEOCODING_API : PUBLIC_GEOCODING_API,
    forecastUrl: apiKey ? CUSTOMER_FORECAST_API : PUBLIC_FORECAST_API,
  };
}

async function fetchOpenMeteo<T>(
  url: string,
  params: Record<string, unknown>,
  apiKey?: string
): Promise<T> {
  try {
    const requestParams = apiKey ? { ...params, apikey: apiKey } : params;
    const response = await axios.get<T>(url, {
      headers: HTTP_HEADERS,
      params: requestParams,
    });
    return response.data;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 429) {
      throw new AppError(
        'Limite de requisições excedido na API meteorológica. Tente novamente em instantes.',
        429
      );
    }
    throw new AppError('Falha ao consultar o serviço meteorológico externo.', 502);
  }
}

function transformForecastData(
  hourly: any,
  daily: any,
  currentTime?: string
): { hourly: HourlyForecast[]; daily: DailyForecast[] } {
  const currentHourIndex = currentTime
    ? hourly.time.findIndex((t: string) => t >= currentTime)
    : 0;

  const startIndex = currentHourIndex === -1 ? 0 : currentHourIndex;
  const nextHours = hourly.time.slice(startIndex, startIndex + 6);

  const transformedHourly: HourlyForecast[] = nextHours.map((timeStr: string, idx: number) => {
    const realIndex = startIndex + idx;

    return {
      time: timeStr.slice(11, 16),
      temp: hourly.temperature_2m[realIndex],
      conditionCode: hourly.weather_code[realIndex],
    };
  });

  const transformedDaily: DailyForecast[] = daily.time.slice(0, 5).map((dateStr: string, idx: number) => {
    const date = new Date(`${dateStr}T12:00:00Z`);
    const dayName =
      idx === 0
        ? 'Hoje'
        : idx === 1
        ? 'Amanhã'
        : date.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });

    const formattedDay = dayName.charAt(0).toUpperCase() + dayName.slice(1);
    const code = daily.weather_code[idx];

    return {
      date: formattedDay,
      minTemp: daily.temperature_2m_min[idx],
      maxTemp: daily.temperature_2m_max[idx],
      condition: getConditionDescription(code),
      conditionCode: code,
    };
  });

  return {
    hourly: transformedHourly,
    daily: transformedDaily,
  };
}

async function fetchForecastAndBuildWeather(
  city: string,
  country: string,
  latitude: number,
  longitude: number
): Promise<WeatherData> {
  const { forecastUrl, apiKey } = getOpenMeteoConfig();

  const weatherData = await fetchOpenMeteo<any>(
    forecastUrl,
    {
      latitude,
      longitude,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
      hourly: 'temperature_2m,weather_code',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min',
      timezone: 'auto',
      forecast_days: 6,
    },
    apiKey
  );

  const { current, hourly, daily } = weatherData;
  const { hourly: transformedHourly, daily: transformedDaily } = transformForecastData(
    hourly,
    daily,
    current.time
  );

  return {
    city,
    country,
    temperature: current.temperature_2m,
    feelsLike: current.apparent_temperature,
    humidity: current.relative_humidity_2m,
    windSpeed: current.wind_speed_10m,
    condition: getConditionDescription(current.weather_code),
    conditionCode: current.weather_code,
    hourly: transformedHourly,
    daily: transformedDaily,
  };
}

export async function getWeatherData(cityName: string): Promise<WeatherData> {
  const normalizedCity = cityName.trim().toLowerCase();
  const cacheKey = `weather:city:${normalizedCity}`;

  const cachedData = weatherCache.get<WeatherData>(cacheKey);
  if (cachedData) {
    console.log(`⚡ [Cache HIT] Servindo dados em memória para cidade: "${cityName}"`);
    return cachedData;
  }

  console.log(`🌐 [Cache MISS] Consultando Open-Meteo para cidade: "${cityName}"`);

  const { geocodingUrl, apiKey } = getOpenMeteoConfig();
  const geoData = await fetchOpenMeteo<GeocodingResponse>(
    geocodingUrl,
    {
      name: cityName,
      count: 1,
      language: 'pt',
      format: 'json',
    },
    apiKey
  );

  const location = geoData.results?.[0];

  if (!location) {
    throw new AppError(`Cidade "${cityName}" não encontrada.`, 404);
  }

  const { latitude, longitude, name: resolvedCity, country_code: country } = location;

  const weatherResult = await fetchForecastAndBuildWeather(
    resolvedCity,
    country?.toUpperCase() || 'N/A',
    latitude,
    longitude
  );

  weatherCache.set(cacheKey, weatherResult);
  return weatherResult;
}

export async function getWeatherDataByCoords(latitude: number, longitude: number): Promise<WeatherData> {
  const roundedLat = latitude.toFixed(2);
  const roundedLon = longitude.toFixed(2);
  const cacheKey = `weather:coords:${roundedLat},${roundedLon}`;

  const cachedData = weatherCache.get<WeatherData>(cacheKey);
  if (cachedData) {
    console.log(`⚡ [Cache HIT] Servindo dados em memória para coordenadas: ${roundedLat}, ${roundedLon}`);
    return cachedData;
  }

  console.log(`🌐 [Cache MISS] Consultando Open-Meteo para coordenadas: ${roundedLat}, ${roundedLon}`);

  const weatherResult = await fetchForecastAndBuildWeather(
    'Sua Localização',
    'GPS',
    latitude,
    longitude
  );

  weatherCache.set(cacheKey, weatherResult);
  return weatherResult;
}