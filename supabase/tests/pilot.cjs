// Drive real orders through the same RPCs as the mobile clients.
module.exports = (db, as) => {
  const step = (user, o, action, data = {}) => as(user, () =>
    db.query('select public.pilot_step($1,$2,$3)', [o.id, action, data]));
  const advance = async (user, o, status, dispatcher = user) => {
    const driver = { name: 'Alex Smith', vehicle: 'Blue van', plate: 'ABC123', phone: '9015550101' };
    const proof = { code: o.number, bags: 2 };
    switch (status) {
      case 'driver_to_pickup': return step(dispatcher, o, 'assign_pickup', driver);
      case 'picked_up':
        await step(user, o, 'collect', proof);
        return step(user, o, 'receive', proof);
      case 'out_for_delivery':
        await step(dispatcher, o, 'assign_return', { ...driver, name: 'Jamie Smith' });
        return step(user, o, 'release', proof);
      case 'delivered': return step(user, o, 'deliver', { ...proof, cash: o.pricing.totalCents });
      default: return as(user, () => db.query('select public.set_order_status($1,$2)', [o.id, status]));
    }
  };
  return { step, advance };
};
