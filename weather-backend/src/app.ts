import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { routes } from './routes.js';
import { swaggerSpec } from './config/swagger.js';

export const app = express();

app.use(cors());
app.use(express.json());

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api', routes);

/**
 * @openapi
 * /health:
 *   get:
 *     summary: Verificação de disponibilidade do servidor BFF
 *     description: Retorna o status operacional da API BFF.
 *     tags:
 *       - Health
 *     responses:
 *       200:
 *         description: Servidor operando normalmente.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: ok
 *                 message:
 *                   type: string
 *                   example: BFF de Clima operando normalmente
 */
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', message: 'BFF de Clima operando normalmente' });
});