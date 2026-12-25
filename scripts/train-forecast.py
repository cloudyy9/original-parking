"""Run from repo root with python scripts/train-forecast.py PATH_TO_CSV."""
import sys, json, hashlib
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor, HistGradientBoostingRegressor
from sklearn.linear_model import LinearRegression
from sklearn.preprocessing import OneHotEncoder
from sklearn.pipeline import make_pipeline
from sklearn.compose import ColumnTransformer
from xgboost import XGBRegressor

path = Path(sys.argv[1])
df = pd.read_csv(path, parse_dates=['timestamp']).sort_values('timestamp')
assert df.timestamp.diff().iloc[1:].eq(pd.Timedelta(hours=1)).all()
assert (df.capacity == 2000).all() and df.occupancy.between(0,2000).all()
assert (df.available_spaces + df.occupancy == df.capacity).all()
# At time t only the calendar and current occupancy are available in LiveLot.
t = df.timestamp.iloc[:-1]
target = df.timestamp.iloc[1:].to_numpy()
def features(h,d,r):
    return np.column_stack((h,d,d>=5,r))
X = features(t.dt.hour,t.dt.day_of_week,df.occupancy.iloc[:-1]/2000)
y = df.occupancy.to_numpy()[1:]
train = target < np.datetime64('2025-07-01')
test = target >= np.datetime64('2025-10-01')
val = ~(train | test)
models = {
 'Linear regression':make_pipeline(ColumnTransformer([('time',OneHotEncoder(),[0,1])],remainder='passthrough'),LinearRegression()),
 'Random forest': RandomForestRegressor(n_estimators=80,min_samples_leaf=6,random_state=42,n_jobs=2),
 'Histogram gradient boosting':HistGradientBoostingRegressor(max_iter=140,max_leaf_nodes=24,random_state=42),
 'XGBoost':XGBRegressor(n_estimators=200,max_depth=5,learning_rate=.08,n_jobs=2,random_state=42)
}
def score(a,b):
    err = a-b
    return dict(mae=float(np.abs(err).mean()),rmse=float(np.sqrt(np.mean(err**2))))
def predict(name,A):
    if name=='Persistence': return A[:,3]*2000
    return np.clip(models[name].predict(A)*2000,0,2000)
results={}
for name in ['Persistence',*models]:
    if name in models: models[name].fit(X[train],y[train]/2000)
    results[name]=score(y[val],predict(name,X[val]))
    print(name,results[name],flush=True)
winner=min(results,key=lambda k:results[k]['mae'])
if winner in models: models[winner].fit(X[~test],y[~test]/2000)
pred=predict(winner,X[test])
active=X[test,0]>=8
metrics={'model':winner,'csvSha256':hashlib.sha256(path.read_bytes()).hexdigest(),
         'rows':len(df),'samples':[int(a.sum()) for a in [train,val,test]],
         'validation':results,'test':score(y[test],pred),
         'testPersistence':score(y[test],predict('Persistence',X[test])),
         'test08to23':score(y[test][active],pred[active])}
print(metrics)
# Only prior occupancy and calendar fields enter inference. Keep labels for evaluation.
rows = [[str(t.iloc[i])[:16], int(df.occupancy.iloc[i]), int(round(float(v))), int(y[i])]
        for i,v in zip(np.flatnonzero(test),pred)]
assert len(rows)==2208 and rows[-1][0]=='2025-12-31 22:00'
out=dict(metrics=metrics,capacity=2000,rows=rows)
Path('public/parking-forecast.json').write_text(json.dumps(out,separators=(',',':')))
Path('docs/forecast-results.json').write_text(json.dumps(metrics,indent=2))
# The campus provides integer counts. Emulate that input resolution on the mall
# holdout, preserving full vs almost full. True labels are never rounded.
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import confusion_matrix, f1_score
def scaled(n,cap):
    return np.where(n>=2000,cap,np.minimum(cap-1,np.rint(n*cap/2000))).astype(int)
A=X.copy()
A[:,3]=scaled(df.occupancy.to_numpy()[:-1],120)/120
full=y==2000
# Do not transfer the mall closing/reset pattern to the hostel.
supported=(A[:,0]>=8)&(A[:,0]<=22)
tr=train&supported
va=val&supported
te=test&supported
def fit(mask):
    model=HistGradientBoostingClassifier(max_iter=90,max_leaf_nodes=12,l2_regularization=1,random_state=42)
    return model.fit(A[mask],full[mask])
classifier=fit(tr)
v=classifier.predict_proba(A[va])[:,1]
threshold=float(max(np.arange(1,100)/100,key=lambda x:f1_score(full[va],v>=x)))
classifier=fit((~test)&supported)
def assess(mask,flag):
    tn,fp,fn,tp=map(int,confusion_matrix(full[mask],flag,labels=[False,True]).ravel())
    return dict(hours=int(mask.sum()),tp=tp,fp=fp,fn=fn,tn=tn,precision=tp/max(tp+fp,1),recall=tp/max(tp+fn,1))
def alert(a):
    return classifier.predict_proba(a)[:,1]>=threshold
onset=te&(A[:,3]<1)
stats=dict(threshold=threshold,full=assess(te,alert(A[te])),newFull=assess(onset,alert(A[onset])),
           unchanged=assess(te,A[te,3]==1),maePercentagePoints=float(np.mean(np.abs(predict(winner,A[te])-y[te]))/20))
print(stats)
day,hour,n=np.indices((7,15,121)).reshape(3,-1)
grid=features(hour+8,day,n/120)
# Percentages stored in basis points. Bounds identify inputs outside historical range.
rates=np.rint(predict(winner,grid)*5).astype(int)
flags=alert(grid).astype(int)
bounds=[]
for i in range(105):
    r=A[(~test)&(A[:,0]==8+i%15)&(A[:,1]==i//15),3]*120
    bounds.append([int(round(r.min())),int(round(r.max()))])
campus=dict(stats=stats,bounds=bounds,rates=rates.reshape(105,121).tolist(),flags=flags.reshape(105,121).tolist())
Path('public/campus-model.json').write_text(json.dumps(campus,separators=(',',':')))
Path('docs/full-results.json').write_text(json.dumps(stats,indent=2))
