# Airline Market Analytics Platform

![Airline Market Analytics](https://img.shields.io/badge/Analytics-Airline%20Market-blue) ![Python](https://img.shields.io/badge/Python-3.11+-green) ![Flask](https://img.shields.io/badge/Flask-2.3+-red) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-blue) ![AI](https://img.shields.io/badge/AI-OpenAI%20GPT--4-orange)

A comprehensive Flask-based web application that analyzes airline booking market demand data to help hostel businesses understand travel trends across Australian cities. The platform combines real-time data collection, AI-powered insights, and interactive analytics to provide actionable business intelligence.

## 🚀 Live Demo

Experience the platform at: [Your Replit App URL]

## 🌟 Key Features

### 📊 **Market Intelligence Dashboard**
- Real-time overview of flight data and market trends
- Interactive charts showing price patterns and route popularity
- Statistics for total flights, routes, and market coverage
- Quick insights into peak travel periods and demand patterns

### 🔍 **Advanced Data Analytics**
- **Multi-source Data Collection**: Intelligent system combining web scraping, APIs, and sample data
- **Interactive Filtering**: Filter by routes, dates, airlines, and booking classes
- **Dynamic Visualizations**: Chart.js powered graphs for price trends and market analysis
- **Export Capabilities**: CSV export functionality for external analysis

### 🤖 **AI-Powered Insights**
- **OpenAI Integration**: GPT-4 powered market analysis and business recommendations
- **Predictive Analytics**: Trend forecasting and demand prediction
- **Business Intelligence**: Tailored insights for hostel planning and investment decisions
- **Automated Reporting**: Regular market intelligence updates

### 🛠 **Professional Development Features**
- **PostgreSQL Database**: Production-ready database with SQLAlchemy ORM
- **Smart Caching**: Intelligent API response caching for performance optimization
- **Error Handling**: Comprehensive exception handling with graceful fallbacks
- **Responsive Design**: Bootstrap-powered responsive UI with modern glass-morphism styling

## 🏗 Architecture Overview

### **Backend Stack**
- **Framework**: Flask 2.3+ with Gunicorn WSGI server
- **Database**: PostgreSQL with SQLAlchemy ORM
- **AI Engine**: OpenAI API (GPT-4) for market analysis
- **Data Collection**: Multi-source approach with intelligent fallbacks
- **Caching**: Built-in response caching for optimal performance

### **Frontend Stack**
- **Templates**: Jinja2 with Bootstrap 5 dark theme
- **Styling**: Custom CSS with glass-morphism effects and gradient backgrounds
- **Charts**: Chart.js for interactive data visualizations
- **Icons**: Feather Icons for consistent UI elements
- **Responsive**: Mobile-first design with progressive enhancement

### **Data Architecture**
```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Data Sources  │───▶│  Collection API  │───▶│   PostgreSQL    │
│                 │    │                  │    │    Database     │
│ • Web Scraping  │    │ • Rate Limiting  │    │ • FlightData    │
│ • Travel APIs   │    │ • Error Handling │    │ • MarketInsight │
│ • Sample Data   │    │ • Caching Layer  │    │ • ApiCache      │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                                ▼
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   AI Analysis   │◀───│  Business Logic  │───▶│   Web Interface │
│                 │    │                  │    │                 │
│ • OpenAI GPT-4  │    │ • Data Processing│    │ • Dashboard     │
│ • Trend Analysis│    │ • Insights Gen.  │    │ • Analytics     │
│ • Predictions   │    │ • Export Utils   │    │ • AI Insights   │
└─────────────────┘    └──────────────────┘    └─────────────────┘
```

## 📋 Prerequisites

- Python 3.11 or higher
- PostgreSQL 12+ (automatically provisioned on Replit)
- OpenAI API key (for AI insights)
- 512MB+ RAM for optimal performance

## ⚡ Quick Start

### **1. Clone and Setup**
```bash
git clone <your-repository-url>
cd airline-market-analytics
```

### **2. Environment Configuration**
Create a `.env` file or set environment variables:
```bash
DATABASE_URL=postgresql://username:password@localhost/dbname
OPENAI_API_KEY=your_openai_api_key_here
SESSION_SECRET=your_secret_key_here
```

### **3. Install Dependencies**
```bash
pip install -r pyproject.toml
```

### **4. Database Setup**
```bash
# Database tables are automatically created on first run
python main.py
```

### **5. Launch Application**
```bash
gunicorn --bind 0.0.0.0:5000 --reuse-port --reload main:app
```

Visit `http://localhost:5000` to access the platform.

## 🔧 Configuration

### **Database Configuration**
The application automatically detects and configures the database:
- **Development**: Uses PostgreSQL via DATABASE_URL
- **Production**: Optimized connection pooling and retry logic
- **Migration**: Automatic table creation and schema updates

### **API Integration**
```python
# OpenAI Configuration
OPENAI_API_KEY = "your-api-key"  # Required for AI insights
OPENAI_MODEL = "gpt-4"          # Default model for analysis

# Data Collection Settings
CACHE_DURATION = 6              # Hours to cache API responses
RATE_LIMIT_DELAY = 2           # Seconds between requests
MAX_FLIGHTS_PER_ROUTE = 1000   # Limit for data collection
```

### **Security Settings**
```python
SESSION_SECRET = "your-secret"   # Required for Flask sessions
DEBUG = False                   # Set to True for development
SQLALCHEMY_ECHO = False        # Set to True for SQL logging
```

## 📚 Usage Guide

### **Getting Started**
1. **Dashboard Overview**: Start with the main dashboard to understand current market data
2. **Data Collection**: Use "Collect Flight Data" to gather information for specific routes
3. **Analysis**: Filter and analyze data using the interactive analysis page
4. **AI Insights**: Generate business intelligence using the AI insights feature
5. **Export**: Download filtered data for external analysis

### **Data Collection Process**
1. Select origin and destination airports from dropdown menus
2. Click "Start Collection" to begin the data gathering process
3. Monitor progress in real-time with the logging system
4. Review collected data in the analysis section

### **Understanding the Data**
- **Routes**: Origin-destination airport pairs (e.g., SYD-MEL)
- **Airlines**: Major Australian carriers (Qantas, Virgin, Jetstar, Rex)
- **Booking Classes**: Economy, Premium Economy, Business
- **Pricing**: Real-time and historical price data
- **Availability**: Seat availability and booking trends

## 🤖 AI Features

### **Market Analysis**
The platform uses OpenAI's GPT-4 to provide:
- **Trend Identification**: Automated detection of market patterns
- **Demand Forecasting**: Predictions for future travel demand
- **Price Analysis**: Insights into pricing strategies and market positioning
- **Business Recommendations**: Actionable advice for hostel businesses

### **Sample AI Insights**
- Peak travel periods for specific routes
- Competitive airline pricing strategies
- Seasonal demand variations
- Investment opportunities in hostel markets

## 📊 API Endpoints

### **Data Collection**
```
POST /collect-data
  Parameters: origin, destination
  Response: Collection status and results
```

### **Analytics API**
```
GET /api/chart-data
  Parameters: route, days
  Response: JSON data for charts and visualizations
```

### **Insights Generation**
```
GET /insights
  Response: AI-generated market insights and recommendations
```

## 🛠 Development

### **Project Structure**
```
airline-market-analytics/
├── app.py                 # Flask application factory
├── main.py               # Application entry point
├── models.py             # Database models
├── routes.py             # Web routes and API endpoints
├── data_collector.py     # Data collection and processing
├── ai_analyzer.py        # AI-powered analysis engine
├── web_scraper.py        # Web scraping utilities
├── templates/            # Jinja2 templates
│   ├── base.html
│   ├── index.html        # Dashboard
│   ├── analysis.html     # Data analysis
│   ├── insights.html     # AI insights
│   ├── tutorial.html     # User guide
│   └── logs.html         # Real-time logging
├── static/
│   ├── css/
│   │   └── custom.css    # Enhanced styling
│   └── js/
│       └── charts.js     # Chart configurations
└── README.md
```

### **Database Models**
```python
# Flight Data Model
class FlightData(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    origin = db.Column(db.String(10), nullable=False)
    destination = db.Column(db.String(10), nullable=False)
    airline = db.Column(db.String(100), nullable=False)
    price = db.Column(db.Float)
    departure_date = db.Column(db.Date)
    booking_class = db.Column(db.String(50))
    availability = db.Column(db.Integer)
    scraped_at = db.Column(db.DateTime, default=datetime.utcnow)
    source_url = db.Column(db.Text)

# Market Insights Model
class MarketInsight(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    route = db.Column(db.String(20), nullable=False)
    insight_type = db.Column(db.String(50), nullable=False)
    insight_data = db.Column(db.JSON)
    ai_summary = db.Column(db.Text)
    confidence_score = db.Column(db.Float)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
```

### **Adding New Features**
1. **New Data Sources**: Extend `data_collector.py` with additional APIs
2. **Enhanced Analytics**: Add new chart types in `static/js/charts.js`
3. **AI Capabilities**: Improve prompts and analysis in `ai_analyzer.py`
4. **UI Components**: Create new templates in `templates/` directory

## 🚀 Deployment

### **Replit Deployment**
The application is designed for seamless Replit deployment:
1. Import the repository into Replit
2. Configure environment variables in Secrets
3. Run the application using the provided configuration

### **Production Deployment**
For production environments:
```bash
# Install production dependencies
pip install gunicorn psycopg2-binary

# Set production environment variables
export FLASK_ENV=production
export DATABASE_URL=your_production_db_url

# Run with Gunicorn
gunicorn --bind 0.0.0.0:8000 --workers 4 main:app
```

### **Docker Deployment**
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY . .
RUN pip install -r requirements.txt
EXPOSE 5000
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "main:app"]
```

## 🔒 Security

### **Data Protection**
- Environment-based secret management
- SQL injection prevention through SQLAlchemy ORM
- CSRF protection with Flask-WTF
- Secure session handling

### **API Security**
- Rate limiting for external API calls
- Request timeout handling
- Error logging without sensitive data exposure

## 📈 Performance

### **Optimization Features**
- **Database Connection Pooling**: Efficient PostgreSQL connections
- **Query Optimization**: Indexed database queries for fast retrieval
- **Caching Strategy**: Smart API response caching
- **Lazy Loading**: Efficient data loading for large datasets

### **Monitoring**
- Real-time logging system for debugging
- Performance metrics tracking
- Error monitoring and alerting

## 🤝 Contributing

### **Development Setup**
1. Fork the repository
2. Create a feature branch: `git checkout -b feature/new-feature`
3. Make changes and test thoroughly
4. Submit a pull request with detailed description

### **Code Standards**
- Follow PEP 8 for Python code style
- Use meaningful variable and function names
- Add docstrings for all functions and classes
- Include unit tests for new features

## 📝 License

This project is licensed under the MIT License. See [LICENSE](LICENSE) file for details.

## 🆘 Support

### **Documentation**
- **User Guide**: Visit `/tutorial` in the application
- **API Documentation**: Available in the `/docs` endpoint
- **Technical Support**: Contact through GitHub issues

### **Common Issues**
- **Database Connection**: Ensure PostgreSQL is running and DATABASE_URL is correct
- **OpenAI API**: Verify API key is valid and has sufficient credits
- **Performance**: Check system resources and database connection pool settings

## 📞 Contact

- **Developer**: Your Name
- **Email**: your.email@example.com
- **GitHub**: [Your GitHub Profile]
- **Project Repository**: [Repository URL]

---

**Built with ❤️ for the Australian travel and hospitality industry**

*Empowering data-driven decisions in the dynamic world of travel and accommodation*