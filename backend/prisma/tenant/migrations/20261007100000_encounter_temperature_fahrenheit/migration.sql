-- clinical_encounters.temperature was stored in degrees Celsius; it is now
-- degrees Fahrenheit. Every existing value was validated to 25-45 C, so a
-- plain conversion is lossless at the column's one-decimal precision.
-- To reverse: SET temperature = round((temperature - 32) * 5 / 9, 1).
UPDATE "clinical_encounters"
SET "temperature" = round("temperature" * 9 / 5 + 32, 1)
WHERE "temperature" IS NOT NULL;
