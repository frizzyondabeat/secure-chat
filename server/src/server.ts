import { httpServer } from './app';
import dotenv from 'dotenv';
import './socket';

dotenv.config();

const PORT = process.env.PORT || 3001;

httpServer.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
