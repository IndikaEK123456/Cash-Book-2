
import { GoogleGenAI } from "@google/genai";
import { ExchangeRates } from "../types";

// Always use the specified initialization pattern with the apiKey property
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const fetchExchangeRates = async (): Promise<ExchangeRates & { sources?: any[] }> => {
  try {
    // Calling generateContent directly with model and prompt
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: "Using Google Finance, find the current LIVE exchange rates for 1 USD to LKR and 1 EUR to LKR. Return the data strictly as JSON with keys 'usdToLkr' and 'eurToLkr'. Ensure values reflect the most recent real-time market data.",
      config: {
        tools: [{ googleSearch: {} }],
        // Request JSON format for easier extraction
        responseMimeType: "application/json",
      }
    });

    // Access the .text property directly (not a method)
    const jsonStr = response.text || '{}';
    const data = JSON.parse(jsonStr);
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
