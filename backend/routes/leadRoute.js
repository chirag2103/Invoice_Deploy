import express from 'express';
import { isAuthenticatedUser } from '../middlewares/auth.js';
import { getLeads, saveLead } from '../controller/leadController.js';

const router = express.Router();
router
  .route('/leads')
  .get(isAuthenticatedUser, getLeads)
  .post(isAuthenticatedUser, saveLead);
router.put('/leads/:id', isAuthenticatedUser, saveLead);

export default router;
