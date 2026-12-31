// Public OAuth client identifiers, one per region and callback. No client secrets.
export const recallClients = {
  "staging": {
    "us-west-2": "rUD7gsJSf3ydYClmw3RpLziO8pgGtuQFIBqSBb9c",
    "us-east-1": "2xXTItRuxWG29r4UneGIwtXlGE3iChUZZKOXZWQw",
    "eu-central-1": "Cr1Hpq9FJGQrSnEH3ZFPytsvKGs5zCBJPiLeoTVy",
    "ap-northeast-1": "2XdRGyYHQIvFZDKQOt7zeSCrYQd6O557E9VgaFL0"
  },
  "production": {
    "us-west-2": "PkqgEmDtiK4FxStWTqIQcjoXpNXZwvhm4CPgMqeW",
    "us-east-1": "n4mMO0rcnJ7eKD8g7iG0TJuFPqDGvCyPHV30Fcsv",
    "eu-central-1": "kgLuheqPfJGTYELvzzX1M7m7YBsM2AXu1B9tK2Qa",
    "ap-northeast-1": "O8yHsBfsjG2H2QRkDYA5kWMUGQwNpLEo5eTEhKIj"
  }
} as const;
