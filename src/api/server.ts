import express from 'express';
import dotenv from 'dotenv';
import { reviewRouter, productsRouter, recipesRouter, ingestRouter } from './routes/index.js';

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT ?? '3000', 10);

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'cheep-mdm' });
});

app.use('/api/review', reviewRouter);
app.use('/api/products', productsRouter);
app.use('/api/recipes', recipesRouter);
app.use('/api/ingest', ingestRouter);

app.listen(PORT, () => {
  console.log(`Cheep MDM API listening on http://localhost:${PORT}`);
});

export default app;
