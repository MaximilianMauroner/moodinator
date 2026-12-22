import { getMoodWeatherIcon } from "@/constants/moodWeather";

export type Sky = "question" | "none" | "sunny" | "partly" | "cloudy" | "rain" | "storm";

export const SKY_HEADINGS: Record<Sky, string> = {
  question: "How are you\nfeeling?",
  none: "No\ncheck-ins",
  sunny: "Sunny\nskies",
  partly: "Partly\nsunny",
  cloudy: "Cloudy\nskies",
  rain: "Steady\nrain",
  storm: "Stormy\nskies",
};

export function skyForMood(mood: number): Sky {
  switch (getMoodWeatherIcon(mood)) {
    case "sunny":
    case "sunny-outline":
      return "sunny";
    case "partly-sunny":
    case "partly-sunny-outline":
      return "partly";
    case "cloud-outline":
    case "cloudy-outline":
      return "cloudy";
    case "rainy":
    case "rainy-outline":
      return "rain";
    case "thunderstorm":
    case "thunderstorm-outline":
      return "storm";
  }
}
