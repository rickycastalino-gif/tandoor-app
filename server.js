const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

const db = new sqlite3.Database('./tandoor.db', (err) => {
    if (err) console.error('Database error:', err);
    else console.log('✓ Database connected');
});

const initDatabase = () => {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            unique_link TEXT UNIQUE NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            customer_name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            event_date DATE NOT NULL,
            event_location TEXT NOT NULL,
            guest_count INTEGER NOT NULL,
            menu_choice TEXT NOT NULL,
            menu_items TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            quoted_price INTEGER,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(customer_id) REFERENCES customers(id)
        )`);
    });
};

initDatabase();

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD
    }
});

const generateUniqueLink = () => crypto.randomBytes(8).toString('hex');

app.get('/customer/:link', (req, res) => {
    const { link } = req.params;
    db.get('SELECT * FROM customers WHERE unique_link = ?', [link], (err, customer) => {
        if (err || !customer) return res.status(404).send('Invalid link');
        res.sendFile(path.join(__dirname, 'public', 'customer-form.html'));
    });
});

app.get('/api/customer/:link', (req, res) => {
    const { link } = req.params;
    db.get('SELECT id, customer_name, email, phone FROM customers WHERE unique_link = ?', [link], (err, customer) => {
        if (err || !customer) return res.status(404).json({ error: 'Customer not found' });
        res.json(customer);
    });
});

app.post('/api/submit-order', (req, res) => {
    const link = req.query.link;
    const { event_date, event_location, guest_count, menu_choice, menu_items } = req.body;
    
    db.get('SELECT * FROM customers WHERE unique_link = ?', [link], (err, customer) => {
        if (err || !customer) return res.json({ error: 'Customer not found' });
        
        db.run(
            `INSERT INTO orders (customer_id, customer_name, email, phone, event_date, event_location, guest_count, menu_choice, menu_items, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
            [customer.id, customer.customer_name, customer.email, customer.phone, event_date, event_location, guest_count, menu_choice, JSON.stringify(menu_items)],
            function(err) {
                if (err) return res.json({ error: err.message });
                res.json({ success: true, orderId: this.lastID });
            }
        );
    });
});
app.post('/api/owner-login', (req, res) => {
    const { password } = req.body;
    if (password === process.env.OWNER_PASSWORD) {
        res.json({ success: true });
    } else {
        res.status(401).json({ error: 'Invalid password' });
    }
});

app.post('/api/create-customer', (req, res) => {
    const { customer_name, email, phone } = req.body;
    const unique_link = generateUniqueLink();
    
    db.run(
        'INSERT INTO customers (customer_name, email, phone, unique_link) VALUES (?, ?, ?, ?)',
        [customer_name, email, phone, unique_link],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, shareLink: `${process.env.BASE_URL}/customer/${unique_link}` });
        }
    );
});


app.get('/api/customers', (req, res) => {
    db.all('SELECT id, customer_name, email, phone, unique_link, created_at FROM customers ORDER BY created_at DESC', (err, rows) => {
        if (err) return res.json({ error: err.message });
        res.json(rows || []);
    });
});

app.get('/api/orders', (req, res) => {
    db.all('SELECT * FROM orders ORDER BY created_at DESC', (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows || []);
    });
});

app.get('/api/order/:id', (req, res) => {
    db.get('SELECT * FROM orders WHERE id = ?', [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row);
    });
});

app.put('/api/order/:id', (req, res) => {
    const { quoted_price, status } = req.body;
    db.run('UPDATE orders SET quoted_price = ?, status = ? WHERE id = ?', [quoted_price, status, req.params.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true });
    });
});


// Menu endpoints
app.post('/api/menu', (req, res) => {
    const { name } = req.body;
    db.run('INSERT INTO menus (name) VALUES (?)', [name], function(err) {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, id: this.lastID });
    });
});

app.get('/api/menus', (req, res) => {
    db.all('SELECT * FROM menus ORDER BY created_at DESC', (err, rows) => {
        res.json(rows || []);
    });
});

app.delete('/api/menu/:id', (req, res) => {
    db.run('DELETE FROM menus WHERE id = ?', [req.params.id], (err) => {
        res.json({ success: true });
    });
});

app.post('/api/category', (req, res) => {
    const { name } = req.body;
    db.run('INSERT INTO categories (name) VALUES (?)', [name], function(err) {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, id: this.lastID });
    });
});

app.get('/api/categories', (req, res) => {
    db.all('SELECT * FROM categories ORDER BY name', (err, rows) => {
        res.json(rows || []);
    });
});

app.delete('/api/category/:id', (req, res) => {
    db.run('DELETE FROM categories WHERE id = ?', [req.params.id], (err) => {
        res.json({ success: true });
    });
});

app.get('/api/menu/:id/config', (req, res) => {
    db.all('SELECT mc.*, c.name as category_name FROM menu_config mc JOIN categories c ON mc.category_id = c.id WHERE mc.menu_id = ?', [req.params.id], (err, rows) => {
        res.json(rows || []);
    });
});

app.post('/api/menu/:id/config', (req, res) => {
    const menuId = req.params.id;
    const config = req.body;
    db.run('DELETE FROM menu_config WHERE menu_id = ?', [menuId], (err) => {
        let completed = 0;
        if (config.length === 0) return res.json({ success: true });
        config.forEach(item => {
            db.run('INSERT INTO menu_config (menu_id, category_id, quantity) VALUES (?, ?, ?)', [menuId, item.category_id, item.quantity], () => {
                completed++;
                if (completed === config.length) res.json({ success: true });
            });
        });
    });
});

app.get('/api/menu-items', (req, res) => {
    db.all('SELECT * FROM menu_items ORDER BY category, item_name', (err, rows) => {
        res.json(rows || []);
    });
});

app.post('/api/menu-item', (req, res) => {
    const { category, item_name, menu_01, menu_02, menu_03 } = req.body;
    
    db.run(
        'INSERT INTO menu_items (category, item_name, menu_01, menu_02, menu_03) VALUES (?, ?, ?, ?, ?)',
        [category, item_name, menu_01 ? 1 : 0, menu_02 ? 1 : 0, menu_03 ? 1 : 0],
        function(err) {
            if (err) return res.json({ success: false, error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

app.put('/api/menu-item/:id', (req, res) => {
    const { category, item_name, menu_01, menu_02, menu_03 } = req.body;
    
    db.run(
        'UPDATE menu_items SET category = ?, item_name = ?, menu_01 = ?, menu_02 = ?, menu_03 = ? WHERE id = ?',
        [category, item_name, menu_01 ? 1 : 0, menu_02 ? 1 : 0, menu_03 ? 1 : 0, req.params.id],
        function(err) {
            if (err) return res.json({ success: false, error: err.message });
            res.json({ success: true });
        }
    );
});

app.delete('/api/menu-item/:id', (req, res) => {
    db.run('DELETE FROM menu_items WHERE id = ?', [req.params.id], (err) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true });
    });
});


app.post('/api/menu-item', (req, res) => {
    const { category, item_name, menu_01, menu_02, menu_03 } = req.body;
    
    db.run(
        'INSERT INTO menu_items (category, item_name, menu_01, menu_02, menu_03) VALUES (?, ?, ?, ?, ?)',
        [category, item_name, menu_01 ? 1 : 0, menu_02 ? 1 : 0, menu_03 ? 1 : 0],
        function(err) {
            if (err) return res.json({ success: false, error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

app.put('/api/menu-item/:id', (req, res) => {
    const { category, item_name, menu_01, menu_02, menu_03 } = req.body;
    
    db.run(
        'UPDATE menu_items SET category = ?, item_name = ?, menu_01 = ?, menu_02 = ?, menu_03 = ? WHERE id = ?',
        [category, item_name, menu_01 ? 1 : 0, menu_02 ? 1 : 0, menu_03 ? 1 : 0, req.params.id],
        function(err) {
            if (err) return res.json({ success: false, error: err.message });
            res.json({ success: true });
        }
    );
});

app.delete('/api/menu-item/:id', (req, res) => {
    db.run('DELETE FROM menu_items WHERE id = ?', [req.params.id], (err) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true });
    });
});


app.listen(PORT, () => {
    console.log(`Tandoor App running on port ${PORT}`);
});
