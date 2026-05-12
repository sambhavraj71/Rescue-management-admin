import { useEffect, useState } from "react";

import axios from "axios";

import "./App.css";

function App() {

  const [sos, setSOS] = useState([]);

  const [loading, setLoading] =
    useState(true);

  useEffect(() => {

    fetchSOS();

  }, []);

  const fetchSOS = async () => {

    try {

      const response =
        await axios.get(
          "https://rescue-management-backend.onrender.com/api/sos/all"
        );

      setSOS(response.data);

      setLoading(false);

    } catch (error) {

      console.log(error);

      setLoading(false);

    }

  };

  return (

    <div className="container">

      <h1 className="title">
        🚨 Rescue Admin Dashboard
      </h1>

      {

        loading ?

        (

          <h2>
            Loading SOS Requests...
          </h2>

        )

        :

        (

          <div className="cardContainer">

            {

              sos.map((item) => (

                <div
                  className="card"
                  key={item._id}
                >

                  <h2>
                    🚑 {item.emergencyType}
                  </h2>

                  <p>
                    <strong>
                      Latitude:
                    </strong>

                    {item.latitude}
                  </p>

                  <p>
                    <strong>
                      Longitude:
                    </strong>

                    {item.longitude}
                  </p>

                  <p>
                    <strong>
                      Name:
                    </strong>

                    {item.userId?.name}
                  </p>

                  <p>
                    <strong>
                      Email:
                    </strong>

                    {item.userId?.email}
                  </p>

                </div>

              ))

            }

          </div>

        )

      }

    </div>

  );

}

export default App;