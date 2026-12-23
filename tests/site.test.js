const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
    CONFIRMATION_MESSAGE,
    validateContactData,
    buildMailtoUrl,
    formatClipboardSummary,
    submitContactForm
} = require('../html/js/main.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const HTML_DIR = path.join(ROOT_DIR, 'html');

test('validateContactData accepts valid form input (including optional message) and rejects invalid fields', () => {
    const valid = validateContactData({
        name: 'Jared Karol',
        email: 'jared@example.com',
        organization: 'Disco Emergo'
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.errors.length, 0);

    const invalid = validateContactData({
        name: '   ',
        email: 'not-an-email'
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length, 2);
});

test('buildMailtoUrl and formatClipboardSummary include sender details and intake answers', () => {
    const formData = {
        name: 'Mercedes Adams',
        email: 'mercedes@example.com',
        organization: 'Acme Learning',
        partnerType: 'Other',
        partnerTypeOther: 'Community Cooperative',
        groupSize: 'A mid-sized department or team (25–75 people)',
        rhythms: [
            'Learn the Steps (Virtual Workshop): 90-minute interactive session for up to 25 people',
            'Lead the Dance (Coaching & Train-the-Trainer): Custom support for internal champions'
        ],
        message: 'Meetings running over time and too many status calls.',
        timeline: '1 to 3 months out'
    };
    const config = {
        fallbackEmail: 'coaching@discoemergo.example.com',
        subjectPrefix: '[Disco Emergo]'
    };

    const mailto = buildMailtoUrl(formData, config);
    assert.match(mailto, /^mailto:coaching@discoemergo\.example\.com\?subject=/);
    const decoded = decodeURIComponent(mailto);
    assert.match(decoded, /Mercedes Adams \(Acme Learning\)/);
    assert.match(decoded, /Other: Community Cooperative/);
    assert.match(decoded, /A mid-sized department or team \(25–75 people\)/);
    assert.match(decoded, /Learn the Steps \(Virtual Workshop\)/);
    assert.match(decoded, /Meetings running over time and too many status calls\./);
    assert.match(decoded, /1 to 3 months out/);

    const clip = formatClipboardSummary(formData, config);
    assert.match(clip, /To: coaching@discoemergo\.example\.com/);
    assert.match(clip, /Organization Name: Acme Learning/);
    assert.match(clip, /1\. Who are we partnering with\?: Other: Community Cooperative/);
    assert.match(clip, /5\. Timeline: 1 to 3 months out/);
});

test('submitContactForm blocks honeypot spam submissions', async () => {
    const res = await submitContactForm({
        name: 'Spam Bot',
        email: 'bot@example.com',
        message: 'Buy cheap links now!',
        botcheck: true
    });
    assert.equal(res.status, 'spam_blocked');
});

test('submitContactForm uses mailto fallback and returns confirmation message when accessKey is empty', async () => {
    const res = await submitContactForm(
        {
            name: 'Alex Rivera',
            email: 'alex@company.com',
            organization: 'Product Team',
            partnerType: 'Corporate / Private Sector Team',
            timeline: 'Within the next 30 days'
        },
        { accessKey: '', fallbackEmail: 'hello@discoemergo.example.com' }
    );
    assert.equal(res.status, 'fallback_mailto');
    assert.equal(res.message, CONFIRMATION_MESSAGE);
    assert.ok(res.mailtoUrl.startsWith('mailto:hello@discoemergo.example.com'));
});

test('submitContactForm sends POST via fetch when plug-and-play accessKey is configured', async () => {
    let capturedUrl = null;
    let capturedOptions = null;

    const mockFetch = async (url, options) => {
        capturedUrl = url;
        capturedOptions = options;
        return { ok: true, status: 200 };
    };

    const res = await submitContactForm(
        {
            name: 'Alex Rivera',
            email: 'alex@company.com',
            organization: 'Engineering',
            partnerType: 'Corporate / Private Sector Team',
            groupSize: 'A tight-knit group (15–25 people)',
            rhythms: ['Practice the Moves (In-Person Intensive): 3.5-hour hands-on workshop for 15–20 people'],
            message: 'We want to host productive meetings that do not suck!',
            timeline: 'Planning ahead for later this year'
        },
        {
            endpointUrl: 'https://api.web3forms.com/submit',
            accessKey: 'test-public-access-key-123'
        },
        mockFetch
    );

    assert.equal(res.status, 'sent_api');
    assert.equal(res.message, CONFIRMATION_MESSAGE);
    assert.equal(capturedUrl, 'https://api.web3forms.com/submit');
    const parsedBody = JSON.parse(capturedOptions.body);
    assert.equal(parsedBody.access_key, 'test-public-access-key-123');
    assert.equal(parsedBody.name, 'Alex Rivera');
    assert.equal(parsedBody.email, 'alex@company.com');
    assert.equal(parsedBody.partnerType, 'Corporate / Private Sector Team');
    assert.equal(parsedBody.groupSize, 'A tight-knit group (15–25 people)');
    assert.equal(parsedBody.timeline, 'Planning ahead for later this year');
});

test('submitContactForm gracefully falls back to mailto if API fetch fails', async () => {
    const failingFetch = async () => {
        throw new Error('Network unreachable');
    };

    const res = await submitContactForm(
        {
            name: 'Alex Rivera',
            email: 'alex@company.com',
            message: 'Testing graceful fallback when offline.'
        },
        {
            endpointUrl: 'https://api.web3forms.com/submit',
            accessKey: 'test-key'
        },
        failingFetch
    );

    assert.equal(res.status, 'fallback_mailto');
    assert.equal(res.message, CONFIRMATION_MESSAGE);
    assert.ok(res.mailtoUrl.startsWith('mailto:'));
});

test('html/index.html and logo assets exist and contain all required sections and PDF content', () => {
    const htmlPath = path.join(HTML_DIR, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // Verify logo assets exist and broken reference is removed
    assert.ok(!html.includes('WhatsApp Image'), 'Broken WhatsApp image path should be removed');
    assert.ok(html.includes('images/logo-transparent.png'), 'Hero should use transparent logo');
    assert.ok(html.includes('images/logo-mark.png'), 'Navbar/footer should use logo mark');

    for (const file of ['images/logo.jpeg', 'images/logo-transparent.png', 'images/logo-mark.png']) {
        const fullPath = path.join(HTML_DIR, file);
        assert.ok(fs.existsSync(fullPath), `Expected asset ${file} to exist in html/`);
        assert.ok(fs.statSync(fullPath).size > 1000, `Expected asset ${file} to be non-empty`);
    }

    // Verify key content from PDF
    assert.match(html, /Host productive meetings/i);
    assert.match(html, /Earn the gift of attendance\./);
    assert.match(html, /Bring a clear point of view\./);
    assert.match(html, /Be dynamic\./);
    assert.match(html, /Measure experience against intention\./);
    assert.match(html, /Give yourself grace\./);
    assert.match(html, /Jared Karol/);
    assert.match(html, /Mercedes Adams/);
    assert.match(html, /Learn, practice, grow — emerge!/);
    assert.match(html, /https:\/\/speakwiseapp\.com\/blog\/time-spent-in-meetings-statistics/);
    assert.match(html, /https:\/\/www\.nber\.org\/papers\/w35706/);
    assert.match(html, /id="learning-journey"/);
    assert.match(html, /The Learning Journey/);
    assert.match(html, /5 Meeting Basics/);
    assert.match(html, /Choreography for Success/);
    assert.match(html, /4 Transitions/);
    assert.match(html, /Mindset Shifts for Leaders/);
    assert.match(html, /id="lets-dance"/);
    assert.match(html, /Team &amp; Organizational Programs/);
    assert.match(html, /Choose Your Rhythm/);
    assert.match(html, /Pathway 1: Learn the Steps \(Virtual Experiences\)/);
    assert.match(html, /Pathway 2: Practice the Moves \(In-Person Workshop\)/);
    assert.match(html, /Pathway 3: Lead the Dance \(Coaching &amp; Train-the-Trainer\)/);
    assert.match(html, /id="contact-form"/);
    assert.match(html, /Start a Conversation with Mercedes &amp; Jared/);
    assert.match(html, /1\. Who are we partnering with\?/);
    assert.match(html, /2\. Roughly how many people are you hoping to include\?/);
    assert.match(html, /3\. Which rhythm catches your eye right now\?/);
    assert.match(html, /4\. What is the biggest meeting or collaboration headache/);
    assert.match(html, /5\. What kind of timeline are you working with\?/);
    assert.match(html, /Send It Over &amp; Let’s Chat/);
});

