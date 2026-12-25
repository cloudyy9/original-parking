# ## 1. Read the hourly records
# 
# Run these cells in order. The input is the mall CSV in Downloads. This notebook trains in memory and leaves the dashboard files and Firebase unchanged.

# %%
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

path = Path.home() / 'Downloads' / 'mall_parking_hourly.csv'
df = pd.read_csv(path, parse_dates=['timestamp']).sort_values('timestamp')
assert df.timestamp.diff().iloc[1:].eq(pd.Timedelta(hours=1)).all()
assert (df.capacity == 2000).all() and df.occupancy.between(0,2000).all()
assert (df.available_spaces + df.occupancy == df.capacity).all()
print(len(df), 'hourly records from', df.timestamp.min(), 'to', df.timestamp.max())
print(df[['timestamp','occupancy','capacity','available_spaces']].iloc[12:16].to_string(index=False))

# ## 2. Build one-hour training pairs
# 
# Each row uses the hour, weekday (Monday = 0), weekend flag and current occupancy fraction. The label is occupancy one hour later. Splitting by target time keeps future labels out of training.

# %%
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
print('Input at',t.iloc[15],X[15])
print('Next hour occupied fraction',y[15]/2000)
for label,mask in [('Training',train),('Validation',val),('Final test',test)]:
    print(label,mask.sum(),str(target[mask][0])[:13], 'through',str(target[mask][-1])[:13])

# ## 3. Compare occupancy models
# 
# Persistence assumes occupancy stays unchanged. Each learned model fits the next-hour occupancy fraction. We convert predictions back to mall bays and select the lowest validation mean absolute error (MAE).

# %%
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

print(pd.DataFrame(results).T.sort_values('mae').round(3))

# ## 4. Evaluate the chosen regressor
# 
# Refit the winner through September 2025 and evaluate on October–December. Errors here are in mall bays. Overnight closures make the all-hours task easier.

# %%
winner=min(results,key=lambda k:results[k]['mae'])
if winner in models: models[winner].fit(X[~test],y[~test]/2000)
pred=predict(winner,X[test])
active=X[test,0]>=8
metrics={'model':winner,'csvSha256':hashlib.sha256(path.read_bytes()).hexdigest(),
         'rows':len(df),'samples':[int(a.sum()) for a in [train,val,test]],
         'validation':results,'test':score(y[test],pred),
         'testPersistence':score(y[test],predict('Persistence',X[test])),
         'test08to23':score(y[test][active],pred[active])}
print(winner)
for key in ['test','testPersistence','test08to23']:
    print(key, {k:round(v,2) for k,v in metrics[key].items()})
j = 16
print('Mall free bays at',t[test].iloc[j],2000-int(round(X[test][j,3]*2000)))
print('Predicted free',2000-round(float(pred[j])),'Actual free',2000-y[test][j])

# ## 5. Train a separate full-capacity classifier
# 
# Full means all 2,000 original bays are occupied at the next hourly reading. Round current inputs to 120-bay resolution while preserving the distinction between full and almost full. Select the decision threshold by validation F1. The threshold is a model score cutoff, not an occupancy percentage.

# %%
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
print('Classifier',type(classifier).__name__,'score cutoff',threshold)

# ## 6. Check warnings on unseen dates
# 
# Only 08:00–22:00 starting hours are eligible. The newFull group excludes cases already full. TP means correct warning, FP false alarm and FN missed full hour. These results describe mall data only.

# %%
def assess(mask,flag):
    tn,fp,fn,tp=map(int,confusion_matrix(full[mask],flag,labels=[False,True]).ravel())
    return dict(hours=int(mask.sum()),tp=tp,fp=fp,fn=fn,tn=tn,precision=tp/max(tp+fp,1),recall=tp/max(tp+fn,1))
def alert(a):
    return classifier.predict_proba(a)[:,1]>=threshold
onset=te&(A[:,3]<1)
stats=dict(threshold=threshold,full=assess(te,alert(A[te])),newFull=assess(onset,alert(A[onset])),
           unchanged=assess(te,A[te,3]==1),maePercentagePoints=float(np.mean(np.abs(predict(winner,A[te])-y[te]))/20))
print(pd.DataFrame({k:stats[k] for k in ['full','newFull','unchanged']}).T.round(3).to_string())

# ## 7. Try your own 120-bay input
# 
# Edit the four counts, weekday and hour and rerun this cell. This estimates the whole lot. The two models predict different outcomes, an average occupied fraction and a full-capacity warning. A campus validation still requires campus observations.

# %%
counts = [18,17,18,18]  # Zones A, B, C, D
weekday = 5  # Saturday
start_hour = 15
assert len(counts)==4 and all(isinstance(c,int) and 0<=c<=30 for c in counts)
assert 0<=weekday<=6 and 8<=start_hour<=22
total=sum(counts)
sample_x=np.array([[start_hour,weekday,int(weekday>=5),total/120]])
seen=A[(~test)&(A[:,0]==start_hour)&(A[:,1]==weekday),3]
print('Occupied',total,'of 120 =',round(total/120*100,2),'%')
if not seen.min() <= total/120 <= seen.max():
    print('Outside the historical occupancy range')
else:
    percent=round(float(predict(winner,sample_x)[0])*5)/100
    print('Next hour occupancy',percent,'%')
    print('Estimated free',120-int(120*percent/100+0.5))
    print('Full predicted' if alert(sample_x)[0] else 'Not full predicted')

# ## 8. Verify the LiveLot model export
# 
# The bridge reads a table of Python predictions for each supported day, hour and occupied count. This cell checks the complete table without replacing it. Run scripts/train-forecast.py from the project root only when you intend to regenerate the files.

# %%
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
model_file=Path.home()/'Downloads'/'original-parking'/'public'/'campus-model.json'
saved=json.loads(model_file.read_text())
for key in ['rates','flags','bounds']:
    assert campus[key]==saved[key],key
print('Matched all',rates.size,'combinations and all occupancy bounds.')