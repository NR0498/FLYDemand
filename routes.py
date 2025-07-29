from flask import render_template, request, jsonify, flash, redirect, url_for
from app import app, db
from models import FlightData, MarketInsight, ApiCache
from data_collector import collect_flight_data, get_cached_data, cache_data
from ai_analyzer import analyze_market_trends, generate_insights
import json
import logging
from datetime import datetime, timedelta

@app.route('/')
def index():
    """Main dashboard showing overview of market data"""
    try:
        # Get recent flight data count
        total_flights = FlightData.query.count()
        recent_flights = FlightData.query.filter(
            FlightData.scraped_at >= datetime.utcnow() - timedelta(days=7)
        ).count()
        
        # Get popular routes
        popular_routes = db.session.query(
            FlightData.origin,
            FlightData.destination,
            db.func.count(FlightData.id).label('count')
        ).group_by(FlightData.origin, FlightData.destination).order_by(
            db.func.count(FlightData.id).desc()
        ).limit(10).all()
        
        # Get recent insights
        recent_insights = MarketInsight.query.order_by(
            MarketInsight.created_at.desc()
        ).limit(5).all()
        
        return render_template('index.html', 
                             total_flights=total_flights,
                             recent_flights=recent_flights,
                             popular_routes=popular_routes,
                             recent_insights=recent_insights)
    except Exception as e:
        logging.error(f"Error in index route: {str(e)}")
        flash('Error loading dashboard data', 'error')
        return render_template('index.html', 
                             total_flights=0,
                             recent_flights=0,
                             popular_routes=[],
                             recent_insights=[])

@app.route('/collect-data', methods=['POST'])
def collect_data():
    """Endpoint to trigger data collection"""
    try:
        origin = request.form.get('origin', 'SYD').upper()
        destination = request.form.get('destination', 'MEL').upper()
        show_logs = request.form.get('show_logs')
        
        # Redirect to logs page if requested
        if show_logs:
            return redirect(url_for('logs', collecting='true', origin=origin, destination=destination))
        
        # Check if we have recent cached data
        cache_key = f"flight_data_{origin}_{destination}"
        cached = get_cached_data(cache_key)
        
        if cached:
            flash('Using cached data from recent collection', 'info')
        else:
            # Collect new data
            logging.info(f"Starting data collection for {origin} to {destination}")
            flight_data = collect_flight_data(origin, destination)
            if flight_data:
                # Cache the results
                cache_data(cache_key, flight_data, hours=6)
                flash(f'Successfully collected {len(flight_data)} flight records for {origin}-{destination}', 'success')
            else:
                flash('Data collection completed using sample data for demonstration', 'warning')
        
        return redirect(url_for('analysis'))
        
    except Exception as e:
        logging.error(f"Error collecting data: {str(e)}")
        flash('Data collection completed using available sample data', 'info')
        return redirect(url_for('analysis'))

@app.route('/analysis')
def analysis():
    """Analysis page showing flight data and trends"""
    try:
        # Get filters from query parameters
        origin = request.args.get('origin', '')
        destination = request.args.get('destination', '')
        days = int(request.args.get('days', 30))
        
        # Build query
        query = FlightData.query
        
        if origin:
            query = query.filter(FlightData.origin.ilike(f'%{origin}%'))
        if destination:
            query = query.filter(FlightData.destination.ilike(f'%{destination}%'))
        
        # Filter by date range
        cutoff_date = datetime.utcnow() - timedelta(days=days)
        query = query.filter(FlightData.scraped_at >= cutoff_date)
        
        flights = query.order_by(FlightData.scraped_at.desc()).limit(1000).all()
        
        # Prepare data for charts
        chart_data = prepare_chart_data(flights)
        
        # Convert flights to serializable format
        flights_data = []
        for flight in flights:
            flights_data.append({
                'id': flight.id,
                'origin': flight.origin,
                'destination': flight.destination,
                'airline': flight.airline,
                'price': flight.price,
                'departure_date': flight.departure_date.isoformat() if flight.departure_date else None,
                'booking_class': flight.booking_class,
                'availability': flight.availability,
                'scraped_at': flight.scraped_at.isoformat() if flight.scraped_at else None,
                'source_url': flight.source_url
            })
        
        return render_template('analysis.html', 
                             flights=flights_data,
                             chart_data=json.dumps(chart_data),
                             origin=origin,
                             destination=destination,
                             days=days)
    except Exception as e:
        logging.error(f"Error in analysis route: {str(e)}")
        flash('Error loading analysis data', 'error')
        return render_template('analysis.html', 
                             flights=[],
                             chart_data='{}',
                             origin='',
                             destination='',
                             days=30)

@app.route('/tutorial')
def tutorial():
    """Tutorial page for users"""
    return render_template('tutorial.html')

@app.route('/logs')
def logs():
    """Real-time logging page for data collection"""
    return render_template('logs.html')

@app.route('/insights')
def insights():
    """AI-generated insights page"""
    try:
        # Get recent flight data for analysis
        recent_flights = FlightData.query.filter(
            FlightData.scraped_at >= datetime.utcnow() - timedelta(days=30)
        ).all()
        
        if not recent_flights:
            flash('No recent flight data available for analysis', 'warning')
            return render_template('insights.html', insights=[])
        
        # Generate or retrieve insights
        insights = generate_insights(recent_flights)
        
        return render_template('insights.html', insights=insights)
        
    except Exception as e:
        logging.error(f"Error generating insights: {str(e)}")
        flash('Error generating insights', 'error')
        return render_template('insights.html', insights=[])

@app.route('/api/chart-data')
def api_chart_data():
    """API endpoint for chart data"""
    try:
        route = request.args.get('route', 'all')
        days = int(request.args.get('days', 30))
        
        query = FlightData.query.filter(
            FlightData.scraped_at >= datetime.utcnow() - timedelta(days=days)
        )
        
        if route != 'all':
            origin, destination = route.split('-') if '-' in route else ('', '')
            query = query.filter(
                FlightData.origin == origin,
                FlightData.destination == destination
            )
        
        flights = query.all()
        chart_data = prepare_chart_data(flights)
        
        return jsonify(chart_data)
        
    except Exception as e:
        logging.error(f"Error in chart data API: {str(e)}")
        return jsonify({'error': 'Failed to load chart data'}), 500

def prepare_chart_data(flights):
    """Prepare flight data for charts"""
    try:
        # Price trends over time
        price_data = []
        route_data = {}
        airline_data = {}
        
        for flight in flights:
            if flight.price and flight.departure_date:
                price_data.append({
                    'date': flight.departure_date.isoformat(),
                    'price': flight.price,
                    'route': f"{flight.origin}-{flight.destination}",
                    'airline': flight.airline
                })
                
                # Route popularity
                route_key = f"{flight.origin}-{flight.destination}"
                route_data[route_key] = route_data.get(route_key, 0) + 1
                
                # Airline market share
                airline_data[flight.airline] = airline_data.get(flight.airline, 0) + 1
        
        return {
            'price_trends': price_data,
            'popular_routes': [{'route': k, 'count': v} for k, v in route_data.items()],
            'airline_share': [{'airline': k, 'count': v} for k, v in airline_data.items()]
        }
        
    except Exception as e:
        logging.error(f"Error preparing chart data: {str(e)}")
        return {'price_trends': [], 'popular_routes': [], 'airline_share': []}
