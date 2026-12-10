import "dotenv/config";
import { createApp } from "./server/app.js";
import { initServerErrorTracking } from "./server/lib/errorTracking.js";

initServerErrorTracking();

const PORT = process.env.PORT || 3000;
const app = createApp();

app.listen(PORT, () => {
  console.log(`GenuineCRO server listening on port ${PORT}`);
});
