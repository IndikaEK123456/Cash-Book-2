import { GoogleGenAI } from "@google/genai";
import { ExchangeRates } from "../types";

// Standard way to access injected env vars in Vite-built projects using define
const apiKey = process.env.API_KEY;
const ai = new GoogleGenAI({ apiKey: apiKey });

export const fetchExchangeRates = async (): Promise<ExchangeRates & { sources?: any[] }> => {
  try {
    if (!apiKey) {
      throw new Error("API Key is missing. Please set API_KEY in environment variables.");
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: "Using Google Finance, find the current LIVE exchange rates for 1 USD to LKR and 1 EUR to LKR. Return the data strictly as JSON with keys 'usdToLkr' and 'eurToLkr'. Ensure values reflect the most recent real-time market data.",
      config: {
        tools: [{ googleSearch: {} }],
        responseMimeType: "application/json",
      }
    });

    const data = JSON.parse(response.text || '{}');
    const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    
    return {
      usdToLkr: Math.ceil(Number(data.usdToLkr) || 310),
      eurToLkr: Math.ceil(Number(data.eurToLkr) || 335),
      lastUpdated: new Date().toLocaleTimeString(),
      sources: sources
    };
  } catch (error) {
    console.error("Error fetching rates via Google Finance (Gemini):", error);
    return {
      usdToLkr: 310,
      eurToLkr: 335,
      lastUpdated: "Manual Fallback"
    };
  }
};