import express from 'express';
import { del, getSchema, list, putSchema } from '../controllers/diagram-controller';

const diagramRouter = express.Router();

diagramRouter.get('/', list);
diagramRouter.get('/:id/schema', getSchema);
diagramRouter.put('/:id/schema', putSchema);
diagramRouter.delete('/:id', del);

export { diagramRouter };
