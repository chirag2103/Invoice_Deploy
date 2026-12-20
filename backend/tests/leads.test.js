import {
  authAgent,
  makeCustomer,
  makeUser,
  sampleProduct,
} from './helpers/index.js';
import SalesLead from '../models/SalesLead.js';

const lead = {
  company: 'Anand Works',
  requirement: 'Overhead crane',
  stage: 'New',
  followUp: '2026-01-01',
};

describe('Sales leads', () => {
  it('tracks notes, rejects stale edits and clears dates on closure', async () => {
    const { token } = await makeUser();
    const api = authAgent(token);
    await api
      .post('/api/leads')
      .send({ ...lead, followUp: '2026-02-30' })
      .expect(400);
    const created = await api.post('/api/leads').send(lead).expect(201);
    const saved = created.body.lead;
    const path = '/api/leads/' + saved._id;
    const { body } = await api.get('/api/leads');
    const updated = {
      ...lead,
      version: saved.__v,
      stage: 'Qualified',
      note: 'Call on Friday',
      followUp: body.today,
    };
    await api.put(path).send(updated).expect(200);
    await api.put(path).send(updated).expect(409);
    const due = await api.get('/api/leads?view=due&search=anand').expect(200);
    expect(due.body.leads[0].history[1].note).toBe('Call on Friday');
    const won = await api
      .put(path)
      .send({ ...updated, version: 1, stage: 'Won', note: 'PO received' })
      .expect(200);
    expect(won.body.lead.followUp).toBeNull();
    expect((await api.get('/api/leads?view=due')).body.leads).toHaveLength(0);
    expect((await api.get('/api/leads?view=open')).body.leads).toHaveLength(0);
  });

  it('isolates enquiries and links a saved quotation to just one lead', async () => {
    await SalesLead.init();
    const { token } = await makeUser();
    const owner = authAgent(token);
    const other = authAgent((await makeUser()).token);
    const customer = await makeCustomer(token);
    const created = await owner
      .post('/api/quotation/new')
      .send({
        customer: customer._id,
        date: '2026-04-04',
        gst: 9,
        gstType: 'intraState',
        quotationProducts: [sampleProduct()],
      })
      .expect(201);
    const quotation = created.body.quotation._id;
    await other
      .post('/api/leads')
      .send({ ...lead, quotation })
      .expect(404);
    const response = await owner
      .post('/api/leads')
      .send({ ...lead, stage: 'Quoted', quotation })
      .expect(201);
    const path = '/api/leads/' + response.body.lead._id;
    await owner
      .post('/api/leads')
      .send({ ...lead, quotation })
      .expect(409);
    expect((await other.get('/api/leads')).body.leads).toHaveLength(0);
    await other
      .put(path)
      .send({ ...lead, version: 0 })
      .expect(404);
    const linked = await owner
      .get('/api/leads?quotation=' + quotation)
      .expect(200);
    expect(linked.body.leads[0].quotation.customer.name).toBe(customer.name);
    const list = await owner.get('/api/quotations').expect(200);
    expect(list.body.quotations[0].sales).toEqual({
      stage: 'Quoted',
      followUp: lead.followUp,
    });
    await owner.delete('/api/quotation/' + quotation).expect(200);
    const orphan = await owner.get('/api/leads').expect(200);
    expect(orphan.body.leads[0].quotation).toBeNull();
    expect(orphan.body.leads[0].history[0].quoteLabel).toBeTruthy();
  });
});
