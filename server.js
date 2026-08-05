const express = require('express');
const mysql = require('mysql2');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public'), {
    index: false
}));

app.use('/public', express.static(path.join(__dirname, 'public')));

app.use(express.json());

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login2.html'));
});

app.get('/login2.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'login2.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

const connection = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'password',
    database: 'RSVP',
});

connection.connect((err) => {
    if (err) {
        console.error('Error connecting to the database:', err.message);
        return;
    }
    console.log('Connected to the MySQL database.');
});

app.get('/events', (req, res) => {
    const query = 'SELECT * FROM Events';
    connection.query(query, (err, results) => {
        if (err) {
            console.error('Error fetching events:', err);
            res.status(500).send('Error fetching events');
        } else {
            res.json(results);
        }
    });
});

app.get('/api/rsvp/events', (req, res) => {
    const { host } = req.query;

    if (!host) {
        return res.status(400).json({ message: 'Host parameter is required' });
    }

    const query = 'SELECT * FROM Events WHERE host = ?';
    connection.query(query, [host], (err, results) => {
        if (err) {
            console.error('Error fetching events:', err);
            return res.status(500).json({ message: 'Error fetching events', error: err });
        }

        res.json(results);
    });
});

app.get('/api/archived-events', (req, res) => {
    const { user_id } = req.query;
    const today = new Date().toISOString().split('T')[0];

    if (!user_id) {
        return res.status(400).json({ message: 'User ID is required' });
    }

    const query = `
        SELECT Events.* 
        FROM Events 
        LEFT JOIN RSVP 
        ON Events.event_id = RSVP.event_id 
        WHERE Events.date < ? 
        AND (RSVP.user_name = ? OR Events.host = ?)
    `;

    connection.query(query, [today, user_id, user_id], (err, results) => {
        if (err) {
            console.error('Error fetching archived events:', err);
            return res.status(500).json({ message: 'Error fetching archived events', error: err });
        }

        res.json(results);
    });
});

app.post('/rsvp', (req, res) => {
    const { user_name, event_id, status } = req.body;

    if (!user_name || !event_id) {
        return res.status(400).json({ message: 'Missing required fields' });
    }

    const defaultStatus = status || 'unanswered';
    const query = 'INSERT INTO RSVP (user_name, event_id, status) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = ?';

    connection.query(query, [user_name, event_id, defaultStatus, defaultStatus], (err) => {
        if (err) {
            console.error('Error saving RSVP:', err);
            return res.status(500).json({ message: 'Error saving RSVP', error: err });
        }

        res.status(200).json({ message: 'RSVP saved successfully' });
    });
});

app.post('/attendance', (req, res) => {
    const { user_id, event_id, checked_in } = req.body;
    const query = 'INSERT INTO Attendance (user_id, event_id, checked_in) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE checked_in = ?';
    connection.query(query, [user_id, event_id, checked_in, checked_in], (err) => {
        if (err) {
            console.error('Error marking attendance:', err);
            res.status(500).send('Error marking attendance');
        } else {
            res.send('Attendance marked successfully');
        }
    });
});

app.post('/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ message: 'Username and password are required' });
    }

    const query = 'SELECT * FROM Users WHERE name = ? AND password = ?';
    connection.query(query, [username, password], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error', error: err });
        }

        const user = results[0];
        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        res.redirect('/index.html');
    });
});

app.post('/register', (req, res) => {
    const { username, password, email } = req.body;

    if (!username || !password) {
        return res.status(400).json({ message: 'Username and password are required' });
    }

    const query = 'INSERT INTO RSVP.Users (name, password, email) VALUES (?, ?, ?)';
    connection.query(query, [username, password, email || null], (err) => {
        if (err) {
            if (err.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({ message: 'Username or email already exists' });
            }
            return res.status(500).json({ message: 'Database error', error: err });
        }

        res.status(201).json({ message: 'Account created successfully' });
    });
});

app.get('/api/upcoming-events', (req, res) => {
    const { user_id } = req.query;
    const today = new Date().toISOString().split('T')[0];

    if (!user_id) {
        return res.status(400).json({ message: 'User ID is required' });
    }

    const query = `
        SELECT Events.* 
        FROM Events 
        LEFT JOIN RSVP 
        ON Events.event_id = RSVP.event_id 
        WHERE Events.date >= ? 
        AND (RSVP.user_name = ? OR Events.host = ?)
    `;

    connection.query(query, [today, user_id, user_id], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Error fetching upcoming events', error: err });
        }

        res.json(results);
    });
});

app.post('/api/create-event', (req, res) => {
    const { name, date, location, invites } = req.body;
    const host = req.body.host || req.headers['x-username'];

    if (!name || !date || !location || !host) {
        return res.status(400).json({ message: 'Missing required fields' });
    }

    const eventQuery = 'INSERT INTO Events (name, date, location, host) VALUES (?, ?, ?, ?)';
    connection.query(eventQuery, [name, date, location, host], (err, result) => {
        if (err) {
            return res.status(500).json({ message: 'Error creating event', error: err });
        }

        const eventId = result.insertId;

        if (invites && invites.length > 0) {
            const rsvpValues = invites.map(userId => [userId, eventId, 'unanswered']);
            const rsvpQuery = 'INSERT INTO RSVP (user_name, event_id, status) VALUES ?';

            connection.query(rsvpQuery, [rsvpValues], (err) => {
                if (err) {
                    return res.status(500).json({ message: 'Error adding invites', error: err });
                }

                res.status(201).json({ message: 'Event created successfully with invites' });
            });
        } else {
            res.status(201).json({ message: 'Event created successfully' });
        }
    });
});

app.get('/api/all-users', (req, res) => {
    const query = 'SELECT user_id, name FROM RSVP.Users';

    connection.query(query, (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Error fetching users', error: err });
        }

        res.json(results);
    });
});

app.get('/api/rsvp-options', (req, res) => {
    const { username } = req.query;

    if (!username) {
        return res.status(400).json({ message: 'Username is required' });
    }

    const query = `
        SELECT Events.event_id, Events.name, Events.date, Events.location, Events.host, RSVP.status
        FROM RSVP.Events AS Events
        INNER JOIN RSVP.RSVP AS RSVP
        ON Events.event_id = RSVP.event_id
        WHERE RSVP.user_name = ?
    `;

    connection.query(query, [username], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Error fetching RSVP options', error: err });
        }

        res.json(results);
    });
});

app.post('/api/update-rsvp', (req, res) => {
    const { username, event_id, status } = req.body;

    if (!username || !event_id || !status) {
        return res.status(400).json({ message: 'Missing required fields' });
    }

    const query = 'UPDATE RSVP.RSVP SET status = ? WHERE user_name = ? AND event_id = ?';

    connection.query(query, [status, username, event_id], (err) => {
        if (err) {
            return res.status(500).json({ message: 'Error updating RSVP status', error: err });
        }

        res.status(200).json({ message: 'RSVP status updated successfully.' });
    });
});

app.get('/api/event-details', (req, res) => {
    const { event_id } = req.query;

    if (!event_id) {
        return res.status(400).json({ message: 'Event ID is required' });
    }

    const query = `
        SELECT Users.name AS user_name, RSVP.status
        FROM RSVP
        JOIN Users ON RSVP.user_name = Users.name
        WHERE RSVP.event_id = ?
    `;

    connection.query(query, [event_id], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Error getting event details', error: err });
        }

        res.json(results);
    });
});

app.post('/change-status', (req, res) => {
    const { eventId, userId, status } = req.body;

    if (!eventId || !userId || !status) {
        return res.status(400).send('Missing required fields');
    }

    const query = 'UPDATE RSVPs SET status = ? WHERE event_id = ? AND user_name = ?';
    connection.query(query, [status, eventId, userId], (err, results) => {
        if (err) {
            return res.status(500).send('Error updating RSVP status');
        }

        if (results.affectedRows === 0) {
            return res.status(404).send('RSVP not found');
        }

        res.send('RSVP status updated successfully');
    });
});

app.use((req, res, next) => {
    const definedRoutes = ['/', '/login2.html', '/events', '/statistics/:event_id'];
    if (definedRoutes.some(route => req.path === route || req.path.startsWith(route.replace(':event_id', '')))) {
        return next();
    }
    res.sendFile(path.join(__dirname, 'public', 'login2.html'));
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});